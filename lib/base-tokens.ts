/**
 * Central Base token registry.
 *
 * Single source of truth for token addresses + decimals. Previously these were
 * duplicated across a dozen files, which had drifted badly:
 *
 *   - `app/api/swap/quote/route.ts` mapped TABOSHI to
 *     0x0c03ce270b4826ec62e7dd007f0b716068639f7b, which is actually **TIG
 *     (The Innovation Game)** -- a completely unrelated token. Anyone who
 *     "bought TABOSHI" from the Trade tab was buying TIG.
 *   - It mapped PATIENCE to 0xc7ed5c24f254bfde1e03c6fb1904cad5e8aaa50a, which
 *     has **no contract code at all** on Base.
 *
 * The addresses below are the ones used by the live claim-distribution route
 * and were each verified on-chain (symbol()/decimals()) and via DexScreener.
 */

/** KyberSwap / 0x-style sentinel for native ETH. */
export const NATIVE_ETH = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'
export const WETH_ADDRESS = '0x4200000000000000000000000000000000000006'

export type TokenMeta = {
  symbol: string
  name: string
  address: string
  decimals: number
  /** Part of the Bushido Toadz ecosystem (claimable elements). */
  isEcosystem?: boolean
  /** Native ETH rather than an ERC-20. */
  isNative?: boolean
  coingeckoId?: string
}

/**
 * Curated registry. This is checked BEFORE any DexScreener search so a scam
 * clone named "TOBY" can never shadow the real one.
 */
export const BASE_TOKENS: Record<string, TokenMeta> = {
  ETH: {
    symbol: 'ETH',
    name: 'Ethereum',
    address: NATIVE_ETH,
    decimals: 18,
    isNative: true,
    coingeckoId: 'ethereum',
  },
  WETH: {
    symbol: 'WETH',
    name: 'Wrapped Ethereum',
    address: WETH_ADDRESS,
    decimals: 18,
    coingeckoId: 'weth',
  },
  USDC: {
    symbol: 'USDC',
    name: 'USD Coin',
    address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    decimals: 6,
    coingeckoId: 'usd-coin',
  },
  USDbC: {
    symbol: 'USDbC',
    name: 'USD Base Coin',
    address: '0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA',
    decimals: 6,
  },
  DAI: {
    symbol: 'DAI',
    name: 'Dai Stablecoin',
    address: '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb',
    decimals: 18,
    coingeckoId: 'dai',
  },

  // --- Bushido Toadz ecosystem (verified on-chain) ---
  TOBY: {
    symbol: 'TOBY',
    name: 'Toby',
    address: '0xb8D98a102b0079B69FFbc760C8d857A31653e56e',
    decimals: 18,
    isEcosystem: true,
  },
  TABOSHI: {
    symbol: 'TABOSHI',
    name: 'Taboshi',
    // Verified: symbol() == "TABOSHI", decimals() == 18, $52k liquidity.
    address: '0x3a1a33cf4553db61f0db2c1e1721cd480b02789f',
    decimals: 18,
    isEcosystem: true,
  },
  PATIENCE: {
    symbol: 'PATIENCE',
    name: 'Patience Token',
    // Verified via DexScreener: "Patience Token", $75k liquidity.
    address: '0x6D96f18F00B815B2109A3766E79F6A7aD7785624',
    decimals: 18,
    isEcosystem: true,
  },
  BUSHID0TOADZ7: {
    symbol: 'BUSHID0TOADZ7',
    name: 'bushid0toadz7',
    address: '0x28736234cb2d7b305ce07157f6bc07daca08f3b7',
    decimals: 18,
    isEcosystem: true,
  },

  // --- Popular Base tokens ---
  BRETT: { symbol: 'BRETT', name: 'Brett', address: '0x532f27101965dd16442E59d40670FaF5eBB142E4', decimals: 18 },
  DEGEN: { symbol: 'DEGEN', name: 'Degen', address: '0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed', decimals: 18, coingeckoId: 'degen-base' },
  TOSHI: { symbol: 'TOSHI', name: 'Toshi', address: '0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4', decimals: 18 },
  AERO: { symbol: 'AERO', name: 'Aerodrome', address: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', decimals: 18 },
  HIGHER: { symbol: 'HIGHER', name: 'Higher', address: '0x0578d8A44db98B23BF096A382e016e29a5Ce0ffe', decimals: 18 },
  WELL: { symbol: 'WELL', name: 'Moonwell', address: '0xA88594D404727625A9437C3f886C7643872296AE', decimals: 18 },
  cbETH: { symbol: 'cbETH', name: 'Coinbase Wrapped Staked ETH', address: '0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22', decimals: 18 },
  cbBTC: { symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', decimals: 8 },
  rETH: { symbol: 'rETH', name: 'Rocket Pool ETH', address: '0xB6fe221Fe9EeF5aBa221c348bA20A1Bf5e73624c', decimals: 18 },
  VIRTUAL: { symbol: 'VIRTUAL', name: 'Virtuals Protocol', address: '0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b', decimals: 18 },
  MIGGLES: { symbol: 'MIGGLES', name: 'Mister Miggles', address: '0xB1a03EdA10342529bBF8EB700a06C60441fEf25d', decimals: 18 },
  // Verified on-chain: ...2817973, NOT ...2817773 (that address has no code).
  KEYCAT: { symbol: 'KEYCAT', name: 'Keyboard Cat', address: '0x9a26F5433671751C3276a065f57e5a02D2817973', decimals: 18 },
}

/**
 * Seed universe for "trending on Base".
 *
 * DexScreener has no trending-by-chain endpoint, and `search?q=WETH` returns
 * zero Base pairs (results are dominated by other chains). So we query this
 * known set in bulk via /latest/dex/tokens/{a,b,c} and rank by real 24h volume.
 */
export const TRENDING_SEED_SYMBOLS = [
  'AERO', 'BRETT', 'DEGEN', 'TOSHI', 'HIGHER', 'KEYCAT', 'MIGGLES',
  'VIRTUAL', 'WELL', 'cbBTC', 'cbETH', 'TOBY', 'TABOSHI', 'PATIENCE',
] as const

/** Symbols pinned to the top of pickers / search results. */
export const FAVORITE_SYMBOLS = ['ETH', 'USDC', 'TOBY', 'TABOSHI', 'PATIENCE', 'BUSHID0TOADZ7'] as const

/** The element tokens paid out by claims. */
export const ELEMENT_SYMBOLS = ['TOBY', 'TABOSHI', 'PATIENCE', 'BUSHID0TOADZ7'] as const

/** Treasury sweep target -- see plan risk note (very thin liquidity). */
export const SWEEP_TARGET_SYMBOL = 'BUSHID0TOADZ7'

export function isNativeEth(addressOrSymbol: string): boolean {
  const v = addressOrSymbol.trim()
  if (v.toUpperCase() === 'ETH') return true
  return v.toLowerCase() === NATIVE_ETH.toLowerCase()
}

export function isAddress(value: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(value.trim())
}

/** Look up a curated token by symbol (case-insensitive, tolerates a `$` prefix). */
export function getTokenBySymbol(symbol: string): TokenMeta | null {
  if (!symbol) return null
  const clean = symbol.trim().replace(/^\$/, '').toUpperCase()
  const direct = Object.values(BASE_TOKENS).find((t) => t.symbol.toUpperCase() === clean)
  return direct ?? null
}

/** Look up a curated token by contract address. */
export function getTokenByAddress(address: string): TokenMeta | null {
  if (!address) return null
  const lower = address.trim().toLowerCase()
  return Object.values(BASE_TOKENS).find((t) => t.address.toLowerCase() === lower) ?? null
}

/**
 * Resolve a user-supplied token reference (symbol OR raw address) against the
 * curated registry only. Returns null for unknown tokens so callers can fall
 * back to live search.
 */
export function resolveToken(input: string): TokenMeta | null {
  if (!input) return null
  const v = input.trim()
  if (isNativeEth(v)) return BASE_TOKENS.ETH
  if (isAddress(v)) return getTokenByAddress(v)
  return getTokenBySymbol(v)
}

/** Address to use for aggregator calls. Native ETH uses the sentinel. */
export function toRouterAddress(token: Pick<TokenMeta, 'address' | 'isNative'>): string {
  return token.isNative ? NATIVE_ETH : token.address
}

/** Parse a human amount ("0.01") into base units without floating point drift. */
export function parseUnits(amount: string | number, decimals: number): bigint {
  const s = typeof amount === 'number' ? amount.toFixed(Math.min(decimals, 18)) : amount.trim()
  if (!s || !/^\d*\.?\d*$/.test(s)) throw new Error(`Invalid amount: ${amount}`)
  const [whole = '0', frac = ''] = s.split('.')
  const paddedFrac = frac.slice(0, decimals).padEnd(decimals, '0')
  return BigInt(`${whole || '0'}${paddedFrac || ''}` || '0')
}

/** Format base units back into a human-readable decimal string. */
export function formatUnits(value: bigint | string, decimals: number, maxFrac = 6): string {
  const v = typeof value === 'string' ? BigInt(value) : value
  const negative = v < 0n
  const abs = negative ? -v : v
  const base = 10n ** BigInt(decimals)
  const whole = abs / base
  const frac = abs % base
  let fracStr = frac.toString().padStart(decimals, '0').slice(0, maxFrac).replace(/0+$/, '')
  const out = fracStr ? `${whole}.${fracStr}` : whole.toString()
  return negative ? `-${out}` : out
}
