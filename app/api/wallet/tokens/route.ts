import { type NextRequest, NextResponse } from "next/server"
import { decodeFunctionResult, encodeFunctionData, erc20Abi, multicall3Abi } from "viem"
import { BASE_TOKENS, NATIVE_ETH, WETH_ADDRESS, formatUnits, isAddress } from "@/lib/base-tokens"
import { limitRoute } from "@/lib/route-rate-limit"
import { publicLogoUrl } from "@/lib/token-logos"

export const maxDuration = 60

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
// Coinbase CDP Node exposes `cdp_listBalances`, a full indexed inventory for any
// Base wallet. Blockscout now 403s/402s server traffic without a key, so this is
// the primary source.
const CDP_RPC_KEYED = () => (CDP_KEY ? `https://api.developer.coinbase.com/rpc/v1/base/${CDP_KEY}` : null)
// Server-only name preferred; the NEXT_PUBLIC_ one is kept for existing deployments.
const CDP_KEY = process.env.COINBASE_CLIENT_KEY || process.env.NEXT_PUBLIC_COINBASE_CLIENT_KEY || ""
const ALCHEMY_RPC = process.env.ALCHEMY_API_KEY ? `https://base-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}` : null
const ALCHEMY_MAX_PAGES = 15 // 100 tokens/page
const CDP_MAX_PAGES = 30 // 100 assets/page
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11"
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

const blockscoutFetchOptions = (fresh: boolean): RequestInit =>
  fresh
    ? { headers: { accept: "application/json" }, cache: "no-store" }
    : { headers: { accept: "application/json" }, next: { revalidate: 15 } }

async function fetchNativeBalance(address: string, fresh: boolean): Promise<{ raw: bigint; price: number | null }> {
  let price: number | null = null
  let raw: bigint | null = null
  try {
    const res = await fetch(`${BLOCKSCOUT}/addresses/${address}`, blockscoutFetchOptions(fresh))
    if (res.ok) {
      const j = await res.json()
      raw = BigInt(j.coin_balance ?? "0")
      price = j.exchange_rate ? Number(j.exchange_rate) : null
    }
  } catch {
    /* fall through */
  }
  // A fresh scan always trusts the chain over the indexer for the balance itself.
  if (fresh || raw === null) {
    const hex = await rpcCall("eth_getBalance", [address, "latest"])
    if (hex) raw = BigInt(hex)
  }
  return { raw: raw ?? 0n, price }
}

/**
 * One Multicall3 round-trip that reads `balanceOf(wallet)` for every address.
 * Returns null if the RPC is unreachable so the caller can keep indexer values.
 */
async function readBalancesOnChain(wallet: string, addresses: string[]): Promise<Map<string, bigint> | null> {
  const out = new Map<string, bigint>()
  if (addresses.length === 0) return out
  const balanceOfData = encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [wallet as `0x${string}`] })
  const calls = addresses.map((target) => ({ target: target as `0x${string}`, allowFailure: true, callData: balanceOfData }))
  const data = encodeFunctionData({ abi: multicall3Abi, functionName: "aggregate3", args: [calls] })
  const hex = await rpcCall("eth_call", [{ to: MULTICALL3, data }, "latest"])
  if (!hex || hex === "0x") return null
  try {
    const results = decodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", data: hex })
    results.forEach((r, i) => {
      if (r.success && r.returnData && r.returnData !== "0x") out.set(addresses[i].toLowerCase(), BigInt(r.returnData))
    })
    return out
  } catch {
    return null
  }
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

async function fetchBlockscoutTokens(address: string, fresh: boolean): Promise<BlockscoutItem[] | null> {
  const items: BlockscoutItem[] = []
  let params = new URLSearchParams({ type: "ERC-20" })

  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetch(`${BLOCKSCOUT}/addresses/${address}/tokens?${params}`, blockscoutFetchOptions(fresh))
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

async function fetchCdpTokens(address: string, fresh: boolean): Promise<BlockscoutItem[] | null> {
  const CDP_RPC = CDP_RPC_KEYED()
  if (!CDP_RPC) {
    console.warn("[wallet/tokens] CDP key not configured (COINBASE_CLIENT_KEY / NEXT_PUBLIC_COINBASE_CLIENT_KEY)")
    return null
  }
  const raw: { address: string; value: string; decimals: number }[] = []
  let pageToken = ""
  try {
    for (let page = 0; page < CDP_MAX_PAGES; page++) {
      const res = await fetch(CDP_RPC, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "cdp_listBalances", params: [{ address, pageToken, pageSize: 100 }] }),
        ...(fresh ? { cache: "no-store" as const } : { next: { revalidate: 30 } }),
      })
      if (!res.ok) {
        console.warn(`[wallet/tokens] CDP HTTP ${res.status} on page ${page}`)
        return page === 0 ? null : finish()
      }
      const j = await res.json()
      if (!j?.result) {
        console.warn(`[wallet/tokens] CDP error on page ${page}: ${String(j?.error?.message ?? "no result").slice(0, 120)}`)
        return page === 0 ? null : finish()
      }
      for (const b of j.result.balances ?? []) {
        if (b?.asset?.type !== "erc20" || !isAddress(b.asset.groupId ?? "")) continue
        raw.push({ address: b.asset.groupId, value: String(b.valueStr ?? b.value ?? "0"), decimals: Number(b.decimals ?? 18) })
      }
      pageToken = j.result.nextPageToken ?? ""
      if (!pageToken) break
    }
  } catch (e) {
    console.warn(`[wallet/tokens] CDP fetch failed: ${(e as Error)?.message?.slice(0, 120)}`)
    if (raw.length === 0) return null
  }
  return finish()

  async function finish(): Promise<BlockscoutItem[]> {
    return toItems(raw)
  }
}

/** Alchemy `alchemy_getTokenBalances` (paged) — fallback inventory when CDP is unavailable. */
async function fetchAlchemyTokens(address: string): Promise<BlockscoutItem[] | null> {
  if (!ALCHEMY_RPC) return null
  const balances: { address: string; value: string }[] = []
  let pageKey: string | undefined
  try {
    for (let page = 0; page < ALCHEMY_MAX_PAGES; page++) {
      const res = await fetch(ALCHEMY_RPC, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "alchemy_getTokenBalances", params: [address, "erc20", pageKey ? { pageKey, maxCount: 100 } : { maxCount: 100 }] }),
        cache: "no-store",
      })
      const j = res.ok ? await res.json() : null
      if (!j?.result) {
        console.warn(`[wallet/tokens] Alchemy HTTP ${res.status} on page ${page}`)
        if (page === 0) return null
        break
      }
      for (const b of j.result.tokenBalances ?? []) {
        if (!isAddress(b?.contractAddress ?? "") || b.error) continue
        const v = BigInt(b.tokenBalance ?? "0x0")
        if (v > 0n) balances.push({ address: b.contractAddress, value: v.toString() })
      }
      pageKey = j.result.pageKey
      if (!pageKey) break
    }
  } catch (e) {
    console.warn(`[wallet/tokens] Alchemy fetch failed: ${(e as Error)?.message?.slice(0, 120)}`)
    if (balances.length === 0) return null
  }
  return toItems(balances.map((b) => ({ ...b, decimals: null })))
}

async function toItems(raw: { address: string; value: string; decimals: number | null }[]): Promise<BlockscoutItem[]> {
    const meta = await readMetadataOnChain(raw.map((r) => r.address))
    return raw.map((r) => {
      const m = meta.get(r.address.toLowerCase())
      return {
        token: {
          address_hash: r.address,
          symbol: m?.symbol ?? null,
          name: m?.name ?? null,
          decimals: String(r.decimals ?? m?.decimals ?? CURATED_BY_ADDRESS.get(r.address.toLowerCase())?.decimals ?? 18),
          exchange_rate: null,
          icon_url: null,
          type: "ERC-20",
        },
        value: r.value,
      }
    })
}

/** symbol()/name() for many tokens via Multicall3, 150 tokens per round-trip. */
async function readMetadataOnChain(addresses: string[]): Promise<Map<string, { symbol: string | null; name: string | null; decimals: number | null }>> {
  const out = new Map<string, { symbol: string | null; name: string | null; decimals: number | null }>()
  const todo = addresses.filter((a) => !CURATED_BY_ADDRESS.has(a.toLowerCase()))
  const symData = encodeFunctionData({ abi: erc20Abi, functionName: "symbol" })
  const nameData = encodeFunctionData({ abi: erc20Abi, functionName: "name" })
  const decData = encodeFunctionData({ abi: erc20Abi, functionName: "decimals" })
  const chunks: string[][] = []
  for (let i = 0; i < todo.length; i += 100) chunks.push(todo.slice(i, i + 100))
  const decodeStr = (hex: string | undefined, fn: "symbol" | "name"): string | null => {
    if (!hex || hex === "0x") return null
    try {
      return String(decodeFunctionResult({ abi: erc20Abi, functionName: fn, data: hex as `0x${string}` })).slice(0, 64)
    } catch {
      // bytes32-style symbol (old tokens)
      try {
        const s = Buffer.from(hex.slice(2, 66), "hex").toString("utf8").replace(/\0+$/, "").trim()
        return s || null
      } catch {
        return null
      }
    }
  }
  for (let i = 0; i < chunks.length; i += 4) {
    await Promise.all(
      chunks.slice(i, i + 4).map(async (chunk) => {
        const calls = chunk.flatMap((target) => [
          { target: target as `0x${string}`, allowFailure: true, callData: symData },
          { target: target as `0x${string}`, allowFailure: true, callData: nameData },
          { target: target as `0x${string}`, allowFailure: true, callData: decData },
        ])
        const data = encodeFunctionData({ abi: multicall3Abi, functionName: "aggregate3", args: [calls] })
        const hex = await rpcCall("eth_call", [{ to: MULTICALL3, data }, "latest"])
        if (!hex || hex === "0x") return
        try {
          const res = decodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", data: hex })
          chunk.forEach((a, k) => {
            const sym = res[3 * k]?.success ? decodeStr(res[3 * k].returnData, "symbol") : null
            const name = res[3 * k + 1]?.success ? decodeStr(res[3 * k + 1].returnData, "name") : null
            const dh = res[3 * k + 2]
            let decimals: number | null = null
            if (dh?.success && dh.returnData.length >= 66) {
              const d = Number(BigInt(dh.returnData.slice(0, 66)))
              if (d >= 0 && d <= 36) decimals = d
            }
            out.set(a.toLowerCase(), { symbol: sym, name, decimals })
          })
        } catch {
          /* skip chunk */
        }
      }),
    )
  }
  return out
}

/** Fill missing prices from DexScreener, 30 addresses per call, best-liquidity pair wins. */
async function fetchDexScreenerPrices(addresses: string[]): Promise<Map<string, { price: number; liq?: number; logo: string | null }>> {
  const out = new Map<string, { price: number; liq?: number; logo: string | null }>()
  const bestLiq = new Map<string, number>()
  const chunks: string[][] = []
  for (let i = 0; i < addresses.length; i += 30) chunks.push(addresses.slice(i, i + 30))
  for (let i = 0; i < chunks.length; i += 6) {
    await Promise.all(
      chunks.slice(i, i + 6).map(async (chunk) => {
        try {
          const res = await fetch(`https://api.dexscreener.com/tokens/v1/base/${chunk.join(",")}`, {
            next: { revalidate: 30 },
          })
          if (!res.ok) return
          const pairs: any[] = await res.json()
          for (const p of pairs) {
            const addr = String(p?.baseToken?.address ?? "").toLowerCase()
            const price = Number(p?.priceUsd)
            const liq = Number(p?.liquidity?.usd ?? 0)
            if (!addr || !Number.isFinite(price) || price <= 0) continue
            if (liq > (bestLiq.get(addr) ?? -1)) {
              bestLiq.set(addr, liq)
              out.set(addr, { price, liq, logo: p?.info?.imageUrl ?? out.get(addr)?.logo ?? null })
            }
          }
        } catch {
          /* skip chunk */
        }
      }),
    )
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
  const limited = await limitRoute(req, "wallet-tokens")
  if (limited) return limited
  const address = req.nextUrl.searchParams.get("address")?.trim() ?? ""
  if (!isAddress(address)) {
    return NextResponse.json({ error: "A valid wallet address is required." }, { status: 400 })
  }

  // `fresh=1` is sent right after a swap: skip every cache and re-read balances
  // from the chain so the indexer's lag can't show a token that was just sold.
  const fresh = req.nextUrl.searchParams.get("fresh") === "1"

  try {
    let source: "cdp" | "alchemy" | "blockscout" | "rpc" = "cdp"
    let items = await fetchCdpTokens(address, fresh)
    if (items === null) {
      source = "alchemy"
      items = await fetchAlchemyTokens(address)
    }
    if (items === null) {
      source = "blockscout"
      items = await fetchBlockscoutTokens(address, fresh)
    }
    if (items === null) {
      source = "rpc"
      items = await fetchCuratedViaRpc(address)
    }

    if (fresh) {
      // Verify every indexed token AND the curated registry (so a freshly bought
      // TOBY/USDC shows up even before Blockscout has indexed the transfer).
      const seen = new Set(items.map((it) => tokenAddress(it).toLowerCase()))
      for (const t of CURATED_BY_ADDRESS.values()) {
        if (!seen.has(t.address.toLowerCase())) {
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
            value: "0",
          })
        }
      }
      const onChain = await readBalancesOnChain(
        address,
        items.map(tokenAddress).filter((a) => isAddress(a)),
      )
      if (onChain) {
        items = items
          .map((it) => {
            const live = onChain.get(tokenAddress(it).toLowerCase())
            return live === undefined ? it : { ...it, value: live.toString() }
          })
          .filter((it) => it.value !== "0")
      }
    }

    const native = await fetchNativeBalance(address, fresh)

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

    const unpriced = erc20s.filter((t) => t.price === null || !t.logo).map((t) => t.address)
    const dexPrices = unpriced.length ? await fetchDexScreenerPrices(unpriced) : new Map<string, { price: number; liq?: number; logo: string | null }>()

    const tokens: WalletToken[] = erc20s.map((t) => {
      const dex = dexPrices.get(t.address.toLowerCase())
      let price = t.price ?? dex?.price ?? null
      let priceSource = t.priceSource ?? (dex ? "dexscreener" : null)
      const balance = formatUnits(t.raw, t.decimals, t.decimals)
      let balanceUSD = price ? Number(balance) * price : 0
      // Unverified bag worth more than its whole pool (or absurd) is a fake valuation:
      // drop the price and flag it so it can't inflate totals or top the list.
      let fakeValue = false
      if (!t.verified && price && (balanceUSD > 1e7 || (dex?.liq !== undefined && balanceUSD > Math.max(dex.liq, 1)))) {
        fakeValue = true
        price = null
        priceSource = null
        balanceUSD = 0
      }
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
        logo: publicLogoUrl(t.address),
        chain: "base",
        isNative: false,
        isStable: t.isStable,
        isEthLike: t.isEthLike,
        verified: t.verified,
        suspicious: !t.verified && (fakeValue || t.flaggedScam || looksLikeSpam(t.symbol, t.name, price !== null)),
      }
    })

    if (native.raw > 0n) {
      const ethPrice =
        native.price ??
        tokens.find((t) => t.address.toLowerCase() === WETH_ADDRESS.toLowerCase())?.price ??
        (await fetchDexScreenerPrices([WETH_ADDRESS])).get(WETH_ADDRESS.toLowerCase())?.price ??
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
        logo: publicLogoUrl(NATIVE_ETH),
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
      { tokens, totalUSD, source, count: tokens.length, fresh },
      { headers: { "Cache-Control": fresh ? "no-store" : "private, max-age=10" } },
    )
  } catch (error) {
    console.error("[v0] wallet tokens error:", error)
    return NextResponse.json({ error: "Could not read this wallet right now. Try again shortly." }, { status: 502 })
  }
}
