/**
 * Live Base token discovery + market data + safety scoring.
 *
 * Sources:
 *  - DexScreener search/token endpoints (liquidity, volume, FDV, price change)
 *  - On-chain `symbol()`/`decimals()` as a fallback for tokens too new to be
 *    indexed by DexScreener.
 */

import { createPublicClient, http, erc20Abi, type Address } from 'viem'
import { base } from 'viem/chains'
import {
  BASE_TOKENS,
  FAVORITE_SYMBOLS,
  TRENDING_SEED_SYMBOLS,
  isAddress,
  getTokenByAddress,
  type TokenMeta,
} from './base-tokens'

const DEX_BASE = 'https://api.dexscreener.com/latest/dex'

/** Liquidity floor below which we require an explicit typed confirmation. */
export const LOW_LIQUIDITY_USD = 10_000

export type RiskLevel = 'safe' | 'moderate' | 'risky' | 'dangerous' | 'unknown'

export type TokenInfo = {
  symbol: string
  name: string
  address: string
  decimals: number
  priceUsd: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
  fdvUsd: number | null
  priceChange24h: number | null
  pairCount: number
  /** Best (deepest) DEX venue. */
  dexId?: string
  pairCreatedAt?: number | null
  imageUrl?: string | null
  isCurated: boolean
  isEcosystem: boolean
  riskLevel: RiskLevel
  warnings: string[]
}

function makeRpc() {
  const url =
    process.env.BASE_RPC_URL || process.env.BASE_RPC_URL_2 || 'https://mainnet.base.org'
  return createPublicClient({ chain: base, transport: http(url) })
}

let rpcClient: ReturnType<typeof makeRpc> | undefined
function getRpc(): ReturnType<typeof makeRpc> {
  if (!rpcClient) rpcClient = makeRpc()
  return rpcClient
}

type DexPair = {
  chainId: string
  dexId?: string
  baseToken: { address: string; symbol: string; name: string }
  quoteToken?: { symbol: string }
  priceUsd?: string
  liquidity?: { usd?: number }
  volume?: { h24?: number }
  fdv?: number
  priceChange?: { h24?: number }
  pairCreatedAt?: number
  info?: { imageUrl?: string }
}

function basePairsFor(pairs: DexPair[] | undefined, address?: string): DexPair[] {
  const list = (pairs ?? []).filter((p) => p.chainId === 'base')
  const scoped = address
    ? list.filter((p) => p.baseToken?.address?.toLowerCase() === address.toLowerCase())
    : list
  return scoped.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))
}

/**
 * Assess token safety from market structure. This is a heuristic, not a
 * guarantee -- it cannot detect every honeypot or malicious tax function.
 */
export function assessRisk(input: {
  liquidityUsd: number | null
  volume24hUsd: number | null
  pairCount: number
  pairCreatedAt?: number | null
  priceChange24h?: number | null
  isCurated: boolean
}): { riskLevel: RiskLevel; warnings: string[] } {
  const { liquidityUsd, volume24hUsd, pairCount, pairCreatedAt, isCurated } = input
  const warnings: string[] = []

  if (liquidityUsd === null) {
    return {
      riskLevel: isCurated ? 'moderate' : 'unknown',
      warnings: ['No liquidity data found. This token may be unlisted or brand new — treat with extreme caution.'],
    }
  }

  if (liquidityUsd < 1_000) warnings.push(`Extremely low liquidity ($${Math.round(liquidityUsd).toLocaleString()}). Even small trades will move the price heavily.`)
  else if (liquidityUsd < LOW_LIQUIDITY_USD) warnings.push(`Low liquidity ($${Math.round(liquidityUsd).toLocaleString()}). Expect meaningful price impact and slippage.`)

  if ((volume24hUsd ?? 0) < 100) warnings.push('Almost no 24h trading volume — quoted USD prices may be stale and unreliable.')
  if (pairCount <= 1) warnings.push('Only one trading pair exists, so there is a single point of liquidity failure.')

  if (pairCreatedAt) {
    const ageDays = (Date.now() - pairCreatedAt) / 86_400_000
    if (ageDays < 3) warnings.push(`Pair is only ${ageDays < 1 ? 'less than a day' : `${Math.floor(ageDays)} days`} old. New tokens carry high rug risk.`)
  }

  const chg = input.priceChange24h
  if (chg !== null && chg !== undefined && Math.abs(chg) >= 80) {
    warnings.push(`Price swung ${chg > 0 ? '+' : ''}${chg.toFixed(0)}% in 24h — possible price anomaly or pump/dump.`)
  }

  let riskLevel: RiskLevel
  if (liquidityUsd >= 100_000 && (volume24hUsd ?? 0) >= 10_000) riskLevel = 'safe'
  else if (liquidityUsd >= LOW_LIQUIDITY_USD) riskLevel = 'moderate'
  else if (liquidityUsd >= 1_000) riskLevel = 'risky'
  else riskLevel = 'dangerous'

  // Curated ecosystem tokens are known-good contracts, but we still surface
  // their real liquidity warnings rather than pretending they're deep.
  if (isCurated && riskLevel === 'dangerous') riskLevel = 'risky'

  return { riskLevel, warnings }
}

function buildInfo(pair: DexPair | undefined, meta: Partial<TokenMeta> & { address: string }, pairCount: number, curated: TokenMeta | null): TokenInfo {
  const liquidityUsd = pair?.liquidity?.usd ?? null
  const volume24hUsd = pair?.volume?.h24 ?? null
  const isCurated = !!curated
  const { riskLevel, warnings } = assessRisk({
    liquidityUsd,
    volume24hUsd,
    pairCount,
    pairCreatedAt: pair?.pairCreatedAt ?? null,
    priceChange24h: pair?.priceChange?.h24 ?? null,
    isCurated,
  })

  return {
    symbol: curated?.symbol ?? pair?.baseToken?.symbol ?? meta.symbol ?? '???',
    name: curated?.name ?? pair?.baseToken?.name ?? meta.name ?? 'Unknown token',
    address: meta.address,
    decimals: curated?.decimals ?? meta.decimals ?? 18,
    priceUsd: pair?.priceUsd ? Number(pair.priceUsd) : null,
    liquidityUsd,
    volume24hUsd,
    fdvUsd: pair?.fdv ?? null,
    priceChange24h: pair?.priceChange?.h24 ?? null,
    pairCount,
    dexId: pair?.dexId,
    pairCreatedAt: pair?.pairCreatedAt ?? null,
    imageUrl: pair?.info?.imageUrl ?? null,
    isCurated,
    isEcosystem: !!curated?.isEcosystem,
    riskLevel,
    warnings,
  }
}

/** Fetch full market data + safety assessment for one token address. */
export async function getTokenInfo(address: string): Promise<TokenInfo | null> {
  if (!isAddress(address)) return null
  const curated = getTokenByAddress(address)

  let pairs: DexPair[] = []
  try {
    const res = await fetch(`${DEX_BASE}/tokens/${address}`, { cache: 'no-store' })
    if (res.ok) {
      const json = await res.json()
      pairs = basePairsFor(json?.pairs, address)
    }
  } catch {
    // fall through to on-chain
  }

  if (pairs.length > 0) {
    return buildInfo(pairs[0], { address, decimals: curated?.decimals }, pairs.length, curated)
  }

  // Not indexed. Confirm it's at least a real ERC-20 before offering it.
  if (curated) {
    // Spread curated first: its address is canonical, so pin it explicitly.
    return buildInfo(undefined, { ...curated, address: curated.address }, 0, curated)
  }
  try {
    const client = getRpc()
    const [symbol, decimals] = await Promise.all([
      client.readContract({ address: address as Address, abi: erc20Abi, functionName: 'symbol' }),
      client.readContract({ address: address as Address, abi: erc20Abi, functionName: 'decimals' }),
    ])
    return buildInfo(undefined, { address, symbol: String(symbol), name: String(symbol), decimals: Number(decimals) }, 0, null)
  } catch {
    return null
  }
}

/**
 * Search any Base token by symbol, name, or raw address.
 * Curated matches are always returned first so clones can't shadow real tokens.
 */
export async function searchTokens(query: string, limit = 8): Promise<TokenInfo[]> {
  const q = query.trim().replace(/^\$/, '')
  if (!q) return []

  if (isAddress(q)) {
    const info = await getTokenInfo(q)
    return info ? [info] : []
  }

  const results: TokenInfo[] = []
  const seen = new Set<string>()

  // 1. Curated registry first.
  const curatedHits = Object.values(BASE_TOKENS).filter(
    (t) => t.symbol.toLowerCase() === q.toLowerCase() || t.name.toLowerCase().includes(q.toLowerCase()),
  )
  for (const t of curatedHits.slice(0, limit)) {
    if (t.isNative) {
      // Native ETH has no DexScreener token page; describe it directly.
      results.push({
        symbol: 'ETH', name: 'Ethereum', address: t.address, decimals: 18,
        priceUsd: null, liquidityUsd: null, volume24hUsd: null, fdvUsd: null,
        priceChange24h: null, pairCount: 0, isCurated: true, isEcosystem: false,
        riskLevel: 'safe', warnings: [], imageUrl: null,
      })
      seen.add(t.address.toLowerCase())
      continue
    }
    const info = await getTokenInfo(t.address)
    if (info) { results.push(info); seen.add(t.address.toLowerCase()) }
  }

  // 2. Live DexScreener search for everything else.
  if (results.length < limit) {
    try {
      const res = await fetch(`${DEX_BASE}/search?q=${encodeURIComponent(q)}`, { cache: 'no-store' })
      if (res.ok) {
        const json = await res.json()
        const pairs = basePairsFor(json?.pairs)
        const byToken = new Map<string, DexPair[]>()
        for (const p of pairs) {
          const addr = p.baseToken?.address?.toLowerCase()
          if (!addr || seen.has(addr)) continue
          if (!byToken.has(addr)) byToken.set(addr, [])
          byToken.get(addr)!.push(p)
        }
        for (const [addr, ps] of byToken) {
          if (results.length >= limit) break
          const curated = getTokenByAddress(addr)
          results.push(buildInfo(ps[0], { address: ps[0].baseToken.address, decimals: curated?.decimals }, ps.length, curated))
          seen.add(addr)
        }
      }
    } catch {
      // search unavailable -- curated results still returned
    }
  }

  return results.slice(0, limit)
}

/**
 * Trending Base tokens ranked by real 24h volume.
 *
 * NOTE: DexScreener has no trending-by-chain endpoint, and `search?q=WETH`
 * returns ZERO Base pairs (results are dominated by other chains), which is why
 * the earlier seed-search approach silently returned an empty list. Instead we
 * query the known Base universe in bulk via /latest/dex/tokens/{a,b,c,...},
 * which does return Base pairs, then rank by 24h volume.
 */
export async function getTrendingTokens(limit = 8): Promise<TokenInfo[]> {
  const seeds = TRENDING_SEED_SYMBOLS.map((s) => BASE_TOKENS[s]).filter(
    (t): t is NonNullable<typeof t> => Boolean(t) && !t.isNative,
  )
  if (seeds.length === 0) return []

  // Keep the best (highest-volume) pair per token, and count pairs per token.
  const best = new Map<string, DexPair>()
  const pairCounts = new Map<string, number>()

  // The bulk endpoint accepts up to 30 comma-separated addresses.
  for (let i = 0; i < seeds.length; i += 30) {
    const batch = seeds.slice(i, i + 30)
    try {
      const res = await fetch(
        `${DEX_BASE}/tokens/${batch.map((t) => t.address.toLowerCase()).join(',')}`,
        { cache: 'no-store' },
      )
      if (!res.ok) continue
      const json = await res.json()
      for (const p of basePairsFor(json?.pairs)) {
        const addr = p.baseToken?.address?.toLowerCase()
        if (!addr) continue
        pairCounts.set(addr, (pairCounts.get(addr) ?? 0) + 1)
        const prev = best.get(addr)
        if (!prev || (p.volume?.h24 ?? 0) > (prev.volume?.h24 ?? 0)) best.set(addr, p)
      }
    } catch {
      // A failed batch shouldn't kill the whole list.
    }
  }

  return [...best.values()]
    .sort((a, b) => (b.volume?.h24 ?? 0) - (a.volume?.h24 ?? 0))
    .slice(0, limit)
    .map((pair) => {
      const addr = pair.baseToken.address
      return buildInfo(
        pair,
        { address: addr },
        pairCounts.get(addr.toLowerCase()) ?? 1,
        getTokenByAddress(addr),
      )
    })
}

/** Favorites, resolved with live market data, for pickers. */
export async function getFavoriteTokens(): Promise<TokenInfo[]> {
  const out: TokenInfo[] = []
  for (const sym of FAVORITE_SYMBOLS) {
    const t = BASE_TOKENS[sym]
    if (!t) continue
    if (t.isNative) {
      out.push({
        symbol: 'ETH', name: 'Ethereum', address: t.address, decimals: 18,
        priceUsd: null, liquidityUsd: null, volume24hUsd: null, fdvUsd: null,
        priceChange24h: null, pairCount: 0, isCurated: true, isEcosystem: false,
        riskLevel: 'safe', warnings: [], imageUrl: null,
      })
      continue
    }
    const info = await getTokenInfo(t.address)
    if (info) out.push(info)
  }
  return out
}
