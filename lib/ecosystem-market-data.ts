/**
 * Real market + holder data for the three ecosystem tokens.
 *
 * Every number here comes from a verifiable source. Nothing is estimated,
 * scaled, or simulated: when a source is unavailable the field is `null` and
 * the UI is expected to show a dash rather than a made-up value.
 *
 *  - Holder counts: Moralis, which counts addresses with a current non-zero
 *    balance (the same definition Basescan uses). Blockscout is the fallback
 *    when Moralis is unavailable, but it's flagged approximate because its
 *    index keeps addresses that once held and later sold out, so it runs
 *    high on high-churn tokens. Basescan's own API puts holder counts behind a
 *    paid plan.
 *  - Price / market cap / 24h change / volume: DexScreener, deepest Base pair
 *    where the token is the base asset.
 *  - 7d / 30d price change: CoinGecko (DexScreener only exposes 24h).
 */

export const ECOSYSTEM_TOKENS = {
  toby: {
    symbol: "TOBY",
    address: "0xb8D98a102b0079B69FFbc760C8d857A31653e56e",
  },
  taboshi: {
    symbol: "TABOSHI",
    address: "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f",
  },
  patience: {
    symbol: "PATIENCE",
    address: "0x6D96f18F00B815B2109A3766E79F6A7aD7785624",
  },
} as const

export type EcosystemTokenKey = keyof typeof ECOSYSTEM_TOKENS

export type TokenMarketData = {
  price: number | null
  /** Circulating market cap in USD (DexScreener `marketCap`). */
  marketCap: number | null
  /** Fully diluted valuation in USD. */
  fdv: number | null
  volume24h: number | null
  liquidityUsd: number | null
  priceChange24h: number | null
  priceChange7d: number | null
  priceChange30d: number | null
  /** Current non-zero-balance holder count, or null when no source is available. */
  holders: number | null
  /** True when `holders` comes from Moralis (Basescan-equivalent). False for the Blockscout approximation. */
  holdersAccurate: boolean
  /** Net holder change over the window, from Moralis. Null when unavailable. */
  holdersChange24h: number | null
  holdersChange7d: number | null
  holdersChange30d: number | null
  sources: string[]
}

export type EcosystemMarketData = Record<EcosystemTokenKey, TokenMarketData>

const FETCH_TIMEOUT_MS = 7000

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "ToadTracker/1.0" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

/**
 * Env values pasted with surrounding quotes ('key' or "key") survive dotenv
 * parsing intact and get sent to the API verbatim, which fails auth. Strip
 * one matching pair of wrapping quotes and any whitespace.
 */
function readSecret(name: string): string | null {
  const raw = process.env[name]?.trim()
  if (!raw) return null
  const unquoted = /^(['"]).*\1$/.test(raw) ? raw.slice(1, -1).trim() : raw
  return unquoted || null
}

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : (v as number)
  return typeof n === "number" && Number.isFinite(n) ? n : null
}

type HolderStats = {
  holders: number
  /** Whether the count is the Basescan-equivalent definition (Moralis) or the Blockscout approximation. */
  accurate: boolean
  change24h: number | null
  change7d: number | null
  change30d: number | null
  source: "moralis" | "blockscout"
}

type MoralisHolderWindow = { change?: unknown; changePercent?: unknown }
type MoralisHolderResponse = {
  totalHolders?: unknown
  holderChange?: { "24h"?: MoralisHolderWindow; "7d"?: MoralisHolderWindow; "30d"?: MoralisHolderWindow }
}

/** Basescan-equivalent holder count (current non-zero balances) plus net change windows. */
// When Moralis rejects the key, skip it for a while instead of calling (and logging) on every request.
let moralisDisabledUntil = 0
const MORALIS_BACKOFF_MS = 30 * 60 * 1000

async function fetchMoralisHolders(address: string): Promise<HolderStats | null> {
  const apiKey = readSecret("MORALIS_API_KEY")
  if (!apiKey || Date.now() < moralisDisabledUntil) return null
  try {
    const res = await fetch(`https://deep-index.moralis.io/api/v2.2/erc20/${address}/holders?chain=base`, {
      headers: { Accept: "application/json", "X-API-Key": apiKey },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    })
    if (!res.ok) {
      // Surface account-level problems (paused plan, bad key) once per call so
      // they show up in server logs instead of silently falling back.
      if (res.status === 401 || res.status === 403) {
        moralisDisabledUntil = Date.now() + MORALIS_BACKOFF_MS
        console.warn(`[market-data] Moralis rejected the API key (${res.status}); using Blockscout fallback; pausing Moralis for 30 min`)
      }
      return null
    }
    const data = (await res.json()) as MoralisHolderResponse
    const holders = num(data.totalHolders)
    if (holders === null || holders <= 0) return null
    return {
      holders: Math.round(holders),
      accurate: true,
      change24h: num(data.holderChange?.["24h"]?.change),
      change7d: num(data.holderChange?.["7d"]?.change),
      change30d: num(data.holderChange?.["30d"]?.change),
      source: "moralis",
    }
  } catch {
    return null
  }
}

/** Blockscout's holder count. Runs high on high-churn tokens; used only as a fallback. */
async function fetchBlockscoutHolders(address: string): Promise<HolderStats | null> {
  const data = (await fetchJson(`https://base.blockscout.com/api/v2/tokens/${address}`)) as
    | { holders_count?: unknown; holders?: unknown }
    | null
  const count = num(data?.holders_count ?? data?.holders)
  if (count === null || count <= 0) return null
  return {
    holders: Math.round(count),
    accurate: false,
    change24h: null,
    change7d: null,
    change30d: null,
    source: "blockscout",
  }
}

export async function fetchHolderStats(address: string): Promise<HolderStats | null> {
  return (await fetchMoralisHolders(address)) ?? (await fetchBlockscoutHolders(address))
}

type DexPair = {
  chainId?: string
  baseToken?: { address?: string }
  priceUsd?: string
  marketCap?: number
  fdv?: number
  liquidity?: { usd?: number }
  volume?: { h24?: number }
  priceChange?: { h24?: number }
}

/**
 * Deepest Base pair where this token is the base asset. Taking `pairs[0]`
 * blindly can return a pair on another chain or one where the token is the
 * quote asset, which yields a wrong price/market cap.
 */
async function fetchDexScreener(address: string) {
  const data = (await fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${address}`)) as
    | { pairs?: DexPair[] }
    | null
  const pair = (data?.pairs ?? [])
    .filter(
      (p) => p.chainId === "base" && p.baseToken?.address?.toLowerCase() === address.toLowerCase(),
    )
    .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0]
  if (!pair) return null
  return {
    price: num(pair.priceUsd),
    marketCap: num(pair.marketCap),
    fdv: num(pair.fdv),
    volume24h: num(pair.volume?.h24),
    liquidityUsd: num(pair.liquidity?.usd),
    priceChange24h: num(pair.priceChange?.h24),
  }
}

async function fetchCoinGecko(address: string) {
  const data = (await fetchJson(
    `https://api.coingecko.com/api/v3/coins/base/contract/${address.toLowerCase()}`,
  )) as {
    market_data?: {
      current_price?: { usd?: number }
      market_cap?: { usd?: number }
      fully_diluted_valuation?: { usd?: number }
      total_volume?: { usd?: number }
      price_change_percentage_24h?: number
      price_change_percentage_7d?: number
      price_change_percentage_30d?: number
    }
  } | null
  const m = data?.market_data
  if (!m) return null
  return {
    price: num(m.current_price?.usd),
    marketCap: num(m.market_cap?.usd),
    fdv: num(m.fully_diluted_valuation?.usd),
    volume24h: num(m.total_volume?.usd),
    priceChange24h: num(m.price_change_percentage_24h),
    priceChange7d: num(m.price_change_percentage_7d),
    priceChange30d: num(m.price_change_percentage_30d),
  }
}

async function fetchTokenMarketData(address: string): Promise<TokenMarketData> {
  const [holderStats, dex, gecko] = await Promise.all([
    fetchHolderStats(address),
    fetchDexScreener(address),
    fetchCoinGecko(address),
  ])

  const sources: string[] = []
  if (holderStats) sources.push(holderStats.source)
  if (dex) sources.push("dexscreener")
  if (gecko) sources.push("coingecko")

  return {
    price: dex?.price ?? gecko?.price ?? null,
    marketCap: dex?.marketCap ?? gecko?.marketCap ?? null,
    fdv: dex?.fdv ?? gecko?.fdv ?? null,
    volume24h: dex?.volume24h ?? gecko?.volume24h ?? null,
    liquidityUsd: dex?.liquidityUsd ?? null,
    priceChange24h: dex?.priceChange24h ?? gecko?.priceChange24h ?? null,
    priceChange7d: gecko?.priceChange7d ?? null,
    priceChange30d: gecko?.priceChange30d ?? null,
    holders: holderStats?.holders ?? null,
    holdersAccurate: holderStats?.accurate ?? false,
    holdersChange24h: holderStats?.change24h ?? null,
    holdersChange7d: holderStats?.change7d ?? null,
    holdersChange30d: holderStats?.change30d ?? null,
    sources,
  }
}

/** Fetch real data for all three ecosystem tokens in parallel. */
export async function fetchEcosystemMarketData(): Promise<EcosystemMarketData> {
  const [toby, taboshi, patience] = await Promise.all([
    fetchTokenMarketData(ECOSYSTEM_TOKENS.toby.address),
    fetchTokenMarketData(ECOSYSTEM_TOKENS.taboshi.address),
    fetchTokenMarketData(ECOSYSTEM_TOKENS.patience.address),
  ])
  return { toby, taboshi, patience }
}

export function formatUsdCompact(value: number | null): string {
  if (value === null) return "—"
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`
  return `$${value.toLocaleString()}`
}

export function formatCountCompact(value: number | null): string {
  if (value === null) return "—"
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`
  return value.toLocaleString()
}
