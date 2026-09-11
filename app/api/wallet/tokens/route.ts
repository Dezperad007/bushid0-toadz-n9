import { type NextRequest, NextResponse } from "next/server"
import { BASE_TOKENS, NATIVE_ETH, WETH_ADDRESS, formatUnits, isAddress } from "@/lib/base-tokens"

export const maxDuration = 30

/**
 * Full ERC-20 inventory for a wallet on Base.
 *
 * Primary source is Base's public Blockscout indexer, which returns EVERY
 * token the wallet holds (including Zora creator/content coins, which are
 * plain ERC-20s on Base) along with USD rates and icons. No API key needed.
 *
 * The previous implementation depended on Alchemy (key not configured) and
 * Moralis (free tier paused) and silently fell back to a 16-token RPC loop,
 * so most of a wallet's holdings never showed up in the agent.
 */

const BLOCKSCOUT = "https://base.blockscout.com/api/v2"
const MAX_PAGES = 4 // 50 tokens per page
const STABLE_SYMBOLS = new Set(["USDC", "USDBC", "USDT", "DAI", "EURC"])
const ETH_LIKE_SYMBOLS = new Set(["ETH", "WETH", "CBETH", "RETH", "WSTETH", "WEETH", "EZETH"])
const RPC_ENDPOINTS = [
  process.env.BASE_RPC_URL,
  process.env.BASE_RPC_URL_2,
  "https://base.drpc.org",
  "https://mainnet.base.org",
].filter((u): u is string => !!u)

const CURATED_BY_ADDRESS = new Map(
  Object.values(BASE_TOKENS)
    .filter((t) => !t.isNative)
    .map((t) => [t.address.toLowerCase(), t] as const),
)

export type WalletToken = {
  address: string
  symbol: string
  name: string
  decimals: number
  /** Base-unit balance as a decimal string, safe for BigInt. */
  rawBalance: string
  /** Full-precision human balance (no float rounding). */
  balance: string
  balanceUSD: number
  price: number | null
  priceSource: "blockscout" | "dexscreener" | "stable" | null
  logo: string | null
  chain: "base"
  isNative: boolean
  isStable: boolean
  isEthLike: boolean
  /** In the curated Bushido registry. */
  verified: boolean
  /** Looks like airdrop spam (URL in name, etc). Hidden from sweeps by default. */
  suspicious: boolean
}

const SPAM_PATTERN = /(https?:\/\/|www\.|\.(com|io|xyz|net|org|app|fi)\b|claim|visit|airdrop|reward|t\.me)/i

function looksLikeSpam(symbol: string, name: string, hasPrice: boolean): boolean {
  if (hasPrice) return false
  return SPAM_PATTERN.test(symbol) || SPAM_PATTERN.test(name) || symbol.length > 20
}

async function rpcCall(method: string, params: unknown[]): Promise<any> {
  for (const endpoint of RPC_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        cache: "no-store",
      })
      if (!res.ok) continue
      const data = await res.json()
      if (data?.result !== undefined && !data.error) return data.result
    } catch {
      /* try next */
    }
  }
  return null
}

async function fetchNativeBalance(address: string): Promise<{ raw: bigint; price: number | null }> {
  try {
    const res = await fetch(`${BLOCKSCOUT}/addresses/${address}`, {
      headers: { accept: "application/json" },
      next: { revalidate: 15 },
    })
    if (res.ok) {
      const j = await res.json()
      const raw = BigInt(j.coin_balance ?? "0")
      const price = j.exchange_rate ? Number(j.exchange_rate) : null
      return { raw, price }
    }
  } catch {
    /* fall through */
  }
  const hex = await rpcCall("eth_getBalance", [address, "latest"])
  return { raw: hex ? BigInt(hex) : 0n, price: null }
}

type BlockscoutItem = {
  token: {
    /** Newer Blockscout returns `address_hash`; older deployments return `address`. */
    address_hash?: string
    address?: string
    symbol: string | null
    name: string | null
    decimals: string | null
    exchange_rate: string | null
    icon_url: string | null
    /** "ok" | "scam" | "neutral" | null — Blockscout's own spam signal. */
    reputation?: string | null
    type: string
  }
  value: string
}

const tokenAddress = (it: BlockscoutItem) => it.token.address_hash ?? it.token.address ?? ""

async function fetchBlockscoutTokens(address: string): Promise<BlockscoutItem[] | null> {
  const items: BlockscoutItem[] = []
  let params = new URLSearchParams({ type: "ERC-20" })

  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetch(`${BLOCKSCOUT}/addresses/${address}/tokens?${params}`, {
      headers: { accept: "application/json" },
      next: { revalidate: 15 },
    })
    if (res.status === 404) return [] // address never seen on Base: genuinely empty
    if (!res.ok) return page === 0 ? null : items
    const j = await res.json()
    items.push(...((j.items ?? []) as BlockscoutItem[]))
    if (!j.next_page_params) break
    params = new URLSearchParams({ type: "ERC-20" })
    for (const [k, v] of Object.entries(j.next_page_params)) params.set(k, String(v))
  }
  return items
}

/** Fill missing prices from DexScreener, 30 addresses per call, best-liquidity pair wins. */
async function fetchDexScreenerPrices(addresses: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (let i = 0; i < addresses.length; i += 30) {
    const chunk = addresses.slice(i, i + 30)
    try {
      const res = await fetch(`https://api.dexscreener.com/tokens/v1/base/${chunk.join(",")}`, {
        next: { revalidate: 30 },
      })
      if (!res.ok) continue
      const pairs: any[] = await res.json()
      const bestLiq = new Map<string, number>()
      for (const p of pairs) {
        const addr = String(p?.baseToken?.address ?? "").toLowerCase()
        const price = Number(p?.priceUsd)
        const liq = Number(p?.liquidity?.usd ?? 0)
        if (!addr || !Number.isFinite(price) || price <= 0) continue
        if (liq > (bestLiq.get(addr) ?? -1)) {
          bestLiq.set(addr, liq)
          out.set(addr, price)
        }
      }
    } catch {
      /* skip chunk */
    }
  }
  return out
}

/** Last-resort scan of the curated registry via raw RPC when Blockscout is down. */
async function fetchCuratedViaRpc(address: string): Promise<BlockscoutItem[]> {
  const padded = address.slice(2).toLowerCase().padStart(64, "0")
  const items: BlockscoutItem[] = []
  const tokens = [...CURATED_BY_ADDRESS.values()]
  for (let i = 0; i < tokens.length; i += 4) {
    const batch = tokens.slice(i, i + 4)
    const results = await Promise.all(
      batch.map((t) => rpcCall("eth_call", [{ to: t.address, data: `0x70a08231${padded}` }, "latest"])),
    )
    batch.forEach((t, idx) => {
      const hex = results[idx]
      if (!hex || hex === "0x") return
      const raw = BigInt(hex)
      if (raw === 0n) return
      items.push({
        token: {
          address_hash: t.address,
          symbol: t.symbol,
          name: t.name,
          decimals: String(t.decimals),
          exchange_rate: null,
          icon_url: null,
          type: "ERC-20",
        },
        value: raw.toString(),
      })
    })
  }
  return items
}

export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get("address")?.trim() ?? ""
  if (!isAddress(address)) {
    return NextResponse.json({ error: "A valid wallet address is required." }, { status: 400 })
  }

  try {
    let source: "blockscout" | "rpc" = "blockscout"
    let items = await fetchBlockscoutTokens(address)
    if (items === null) {
      source = "rpc"
      items = await fetchCuratedViaRpc(address)
    }

    const native = await fetchNativeBalance(address)

    // Normalise every ERC-20 first so we know which ones still need a price.
    const erc20s = items
      .map((it) => {
        const decimals = Number(it.token.decimals ?? 18)
        if (!Number.isFinite(decimals) || decimals < 0 || decimals > 36) return null
        let raw: bigint
        try {
          raw = BigInt(it.value ?? "0")
        } catch {
          return null
        }
        if (raw <= 0n) return null
        const address = tokenAddress(it)
        if (!isAddress(address)) return null
        const addr = address.toLowerCase()
        const curated = CURATED_BY_ADDRESS.get(addr)
        const symbol = (curated?.symbol ?? it.token.symbol ?? "???").trim()
        const name = (curated?.name ?? it.token.name ?? "Unknown token").trim()
        const upper = symbol.toUpperCase()
        const rate = it.token.exchange_rate ? Number(it.token.exchange_rate) : NaN
        const isStable = STABLE_SYMBOLS.has(upper)
        return {
          address,
          symbol,
          name,
          decimals,
          raw,
          flaggedScam: it.token.reputation === "scam",
          price: Number.isFinite(rate) && rate > 0 ? rate : isStable ? 1 : null,
          priceSource: (Number.isFinite(rate) && rate > 0 ? "blockscout" : isStable ? "stable" : null) as WalletToken["priceSource"],
          logo: it.token.icon_url ?? null,
          verified: !!curated,
          isStable,
          isEthLike: ETH_LIKE_SYMBOLS.has(upper) || addr === WETH_ADDRESS.toLowerCase(),
        }
      })
      .filter((t): t is NonNullable<typeof t> => t !== null)

    const unpriced = erc20s.filter((t) => t.price === null).map((t) => t.address)
    const dexPrices = unpriced.length ? await fetchDexScreenerPrices(unpriced) : new Map<string, number>()

    const tokens: WalletToken[] = erc20s.map((t) => {
      const dex = dexPrices.get(t.address.toLowerCase())
      const price = t.price ?? dex ?? null
      const priceSource = t.priceSource ?? (dex ? "dexscreener" : null)
      const balance = formatUnits(t.raw, t.decimals, t.decimals)
      const balanceUSD = price ? Number(balance) * price : 0
      return {
        address: t.address,
        symbol: t.symbol,
        name: t.name,
        decimals: t.decimals,
        rawBalance: t.raw.toString(),
        balance,
        balanceUSD,
        price,
        priceSource,
        logo: t.logo,
        chain: "base",
        isNative: false,
        isStable: t.isStable,
        isEthLike: t.isEthLike,
        verified: t.verified,
        suspicious: !t.verified && (t.flaggedScam || looksLikeSpam(t.symbol, t.name, price !== null)),
      }
    })

    if (native.raw > 0n) {
      const ethPrice =
        native.price ??
        tokens.find((t) => t.address.toLowerCase() === WETH_ADDRESS.toLowerCase())?.price ??
        null
      const balance = formatUnits(native.raw, 18, 18)
      tokens.unshift({
        address: NATIVE_ETH,
        symbol: "ETH",
        name: "Ethereum",
        decimals: 18,
        rawBalance: native.raw.toString(),
        balance,
        balanceUSD: ethPrice ? Number(balance) * ethPrice : 0,
        price: ethPrice,
        priceSource: native.price ? "blockscout" : ethPrice ? "dexscreener" : null,
        logo: "https://assets.coingecko.com/coins/images/279/small/ethereum.png",
        chain: "base",
        isNative: true,
        isStable: false,
        isEthLike: true,
        verified: true,
        suspicious: false,
      })
    }

    tokens.sort((a, b) => {
      if (a.isNative !== b.isNative) return a.isNative ? -1 : 1
      if (b.balanceUSD !== a.balanceUSD) return b.balanceUSD - a.balanceUSD
      return a.symbol.localeCompare(b.symbol)
    })

    const totalUSD = tokens.reduce((s, t) => s + t.balanceUSD, 0)

    return NextResponse.json(
      { tokens, totalUSD, source, count: tokens.length },
      { headers: { "Cache-Control": "private, max-age=10" } },
    )
  } catch (error) {
    console.error("[v0] wallet tokens error:", error)
    return NextResponse.json({ error: "Could not read this wallet right now. Try again shortly." }, { status: 502 })
  }
}
