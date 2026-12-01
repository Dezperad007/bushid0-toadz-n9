import { NextRequest, NextResponse } from "next/server"
import { limitRoute } from "@/lib/route-rate-limit"
import { alchemyTransfers, etherscanList, normalizeAlchemy, normalizeBlockscout, normalizeEtherscan, normalizeMoralis } from "@/lib/wallet-activity"

/**
 * GET /api/wallet/activity?address=0x…  Read-only recent Base activity for one address.
 * Blockscout first (no key), then Etherscan V2 (chainid 8453, BASESCAN_API_KEY), then Moralis
 * wallet history (chain=base, MORALIS_API_KEY), then Alchemy.
 * Keys are only ever placed in the outbound request URL; they are never logged or returned.
 */
const BLOCKSCOUT = "https://base.blockscout.com/api/v2"

/** Why each source gave nothing, for diagnosing (statuses and Etherscan's public message only; never keys). */
type Diag = Record<string, string>

/** Etherscan's public error text, reduced to a safe category. */
function etherscanReason(body: any): string {
  const r = typeof body?.result === "string" ? body.result : String(body?.message ?? "")
  if (/free api access is not supported/i.test(r)) return "plan does not cover Base"
  if (/invalid api key|missing/i.test(r)) return "key rejected"
  if (/rate limit/i.test(r)) return "rate limited"
  return "error"
}

async function blockscout(address: string, diag: Diag) {
  const opts = { headers: { accept: "application/json", "User-Agent": "BushidoToadz/1.0" }, signal: AbortSignal.timeout(6000), next: { revalidate: 20 } } as RequestInit
  const [a, b] = await Promise.all([
    fetch(`${BLOCKSCOUT}/addresses/${address}/transactions`, opts).catch(() => null),
    fetch(`${BLOCKSCOUT}/addresses/${address}/token-transfers`, opts).catch(() => null),
  ])
  if (!a?.ok && !b?.ok) {
    diag.blockscout = a ? `http ${a.status}` : "unreachable"
    return null
  }
  const txs = a?.ok ? ((await a.json().catch(() => ({}))).items ?? []) : []
  const transfers = b?.ok ? ((await b.json().catch(() => ({}))).items ?? []) : []
  return normalizeBlockscout(address, txs, transfers)
}

const ETHERSCAN = "https://api.etherscan.io/v2/api"

async function etherscan(address: string, diag: Diag) {
  const key = process.env.BASESCAN_API_KEY
  if (!key || key.length < 10) {
    diag.etherscan = "not configured"
    return null
  }
  const q = (action: string) =>
    `${ETHERSCAN}?chainid=8453&module=account&action=${action}&address=${address}&startblock=0&endblock=99999999&page=1&offset=25&sort=desc&apikey=${encodeURIComponent(key)}`
  const get = (action: string) =>
    fetch(q(action), { headers: { accept: "application/json" }, signal: AbortSignal.timeout(7000), cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) {
          diag.etherscan = `http ${r.status}`
          return null
        }
        const body = await r.json()
        const list = etherscanList(body)
        if (list === null) diag.etherscan = etherscanReason(body)
        return list
      })
      .catch(() => {
        diag.etherscan = "unreachable"
        return null
      })
  const [txs, tokens, nfts] = await Promise.all([get("txlist"), get("tokentx"), get("tokennfttx")])
  if (txs === null && tokens === null && nfts === null) return null
  return normalizeEtherscan(address, txs ?? [], tokens ?? [], nfts ?? [])
}

const MORALIS = "https://deep-index.moralis.io/api/v2.2"

/** Moralis error, reduced to a safe category (status code and generic words only). */
function moralisReason(status: number, body: any): string {
  const m = String(body?.message ?? "")
  if (/plan|upgrade|not (supported|available)|unsupported chain/i.test(m)) return `http ${status}: plan does not cover this`
  if (status === 401 || /invalid|token|key/i.test(m)) return `http ${status}: key rejected`
  if (status === 429 || /limit|exceeded|quota|compute units/i.test(m)) return `http ${status}: rate or usage limit`
  return `http ${status}`
}

async function moralis(address: string, diag: Diag) {
  const key = process.env.MORALIS_API_KEY
  if (!key || key.length < 10) {
    diag.moralis = "not configured"
    return null
  }
  try {
    const r = await fetch(`${MORALIS}/wallets/${address}/history?chain=base&order=DESC&limit=25`, {
      headers: { accept: "application/json", "X-API-Key": key },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    })
    const body = await r.json().catch(() => null)
    if (!r.ok) {
      diag.moralis = moralisReason(r.status, body)
      return null
    }
    if (!Array.isArray(body?.result)) {
      diag.moralis = "unexpected response"
      return null
    }
    return normalizeMoralis(address, body.result)
  } catch {
    diag.moralis = "unreachable"
    return null
  }
}

async function alchemy(address: string, diag: Diag) {
  const key = process.env.ALCHEMY_API_KEY
  if (!key || key === "demo" || key.length < 10) {
    diag.alchemy = "not configured"
    return null
  }
  const url = `https://base-mainnet.g.alchemy.com/v2/${key}`
  const common = { fromBlock: "0x0", toBlock: "latest", category: ["external", "erc20", "erc721", "erc1155"], withMetadata: true, excludeZeroValue: true, maxCount: "0x14", order: "desc" }
  const call = async (p: object): Promise<{ transfers: any[] } | { error: string }> => {
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "alchemy_getAssetTransfers", params: [p] }), signal: AbortSignal.timeout(6000), cache: "no-store" })
      const body = await r.json().catch(() => null)
      return alchemyTransfers(r.status, body)
    } catch {
      return { error: "unreachable" }
    }
  }
  const [sent, received] = await Promise.all([call({ ...common, fromAddress: address }), call({ ...common, toAddress: address })])
  if ("error" in sent) {
    diag.alchemy = sent.error
    return null
  }
  if ("error" in received) {
    diag.alchemy = received.error
    return null
  }
  return normalizeAlchemy(address, [...sent.transfers, ...received.transfers])
}

export async function GET(req: NextRequest) {
  const limited = await limitRoute(req, "wallet-activity")
  if (limited) return limited
  const address = req.nextUrl.searchParams.get("address") ?? ""
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return NextResponse.json({ error: "A valid 0x address is required." }, { status: 400 })
  let source: "blockscout" | "etherscan" | "moralis" | "alchemy" = "blockscout"
  const diag: Diag = {}
  let items = await blockscout(address, diag)
  if (!items) {
    source = "etherscan"
    items = await etherscan(address, diag)
  }
  if (!items) {
    source = "moralis"
    items = await moralis(address, diag)
  }
  if (!items) {
    source = "alchemy"
    items = await alchemy(address, diag)
  }
  if (!items) return NextResponse.json({ items: [], unavailable: true, error: "Activity is unavailable right now. Try again shortly.", sources: diag })
  return NextResponse.json({ items, source }, { headers: { "Cache-Control": "private, max-age=15" } })
}
