/**
 * Claim payout price safety. Pure helpers (no app imports) so they are unit-tested
 * directly. The claim route still decides WHAT to pay (targetUsdForPoints); this
 * module only decides whether the price used to convert USD -> tokens is safe, and
 * caps a single claim, so a bad price can never empty the distribution wallet.
 *
 * Rules:
 *  - Market tokens: price = the MOST LIQUID Base pair where the claim token is the
 *    base token, and only if that pair holds at least `minLiquidityUsd`.
 *    No pair / thin pair / fetch error => the token is paused (never a stale fallback).
 *  - Fixed-price tokens (no market pair exists, e.g. BUSHID0TOADZ7): an explicit,
 *    configured price. This is the existing payout design for those tokens.
 *  - Deviation: compared with the median price implied by the last live claims of
 *    the same token in the past `referenceWindowHours`. A price far BELOW the
 *    reference would pay out too many tokens, so it pauses that token. With no
 *    recent claims there is no reference, so a pause lasts at most that window.
 *  - Hard per-claim caps in USD and in tokens (per symbol).
 *  All limits are env-configurable with these in-code defaults.
 */

export type DexPair = {
  chainId?: string
  priceUsd?: string | number | null
  baseToken?: { address?: string }
  liquidity?: { usd?: number | null } | null
  pairAddress?: string
}

export type ClaimPriceConfig = {
  minLiquidityUsd: number
  maxDrop: number // 0.5 => refuse below 50% of the reference
  maxRise: number // 3 => refuse above 3x the reference
  referenceWindowHours: number
  maxUsdPerClaim: number
  maxTokensPerClaim: Record<string, number>
  fixedPrices: Record<string, number>
}

// From live claims (last 60 days): the largest single claim used 650 points
// (~$0.22 in BUSHID0TOADZ7, ~$0.04 in the others). Token caps are ~10x the largest
// amounts paid, leaving room for a falling price while stopping a broken one.
export const DEFAULT_MAX_TOKENS_PER_CLAIM: Record<string, number> = {
  TOBY: 125_000_000,
  TABOSHI: 0.1,
  PATIENCE: 0.5,
  BUSHID0TOADZ7: 850_000,
}
export const DEFAULT_FIXED_PRICES: Record<string, number> = {
  // No DEX pair exists for this token; the payout has always used this price.
  BUSHID0TOADZ7: 0.000015,
}
export const DEFAULT_CLAIM_PRICE_CONFIG: ClaimPriceConfig = {
  minLiquidityUsd: 10_000,
  maxDrop: 0.5,
  maxRise: 3,
  referenceWindowHours: 24,
  maxUsdPerClaim: 1.5,
  maxTokensPerClaim: DEFAULT_MAX_TOKENS_PER_CLAIM,
  fixedPrices: DEFAULT_FIXED_PRICES,
}

function positive(raw: string | undefined, fallback: number): number {
  const n = raw === undefined || raw === "" ? NaN : Number(raw)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function claimPriceConfig(env: Record<string, string | undefined> = process.env): ClaimPriceConfig {
  const d = DEFAULT_CLAIM_PRICE_CONFIG
  const maxTokensPerClaim: Record<string, number> = {}
  for (const [sym, def] of Object.entries(d.maxTokensPerClaim)) maxTokensPerClaim[sym] = positive(env[`CLAIM_MAX_TOKENS_${sym}`], def)
  const fixedPrices: Record<string, number> = {}
  for (const [sym, def] of Object.entries(d.fixedPrices)) fixedPrices[sym] = positive(env[`CLAIM_FIXED_PRICE_${sym}`], def)
  return {
    minLiquidityUsd: positive(env.CLAIM_MIN_LIQUIDITY_USD, d.minLiquidityUsd),
    maxDrop: Math.min(positive(env.CLAIM_PRICE_MAX_DROP, d.maxDrop), 0.95),
    maxRise: Math.max(positive(env.CLAIM_PRICE_MAX_RISE, d.maxRise), 1.05),
    referenceWindowHours: positive(env.CLAIM_PRICE_REFERENCE_HOURS, d.referenceWindowHours),
    maxUsdPerClaim: positive(env.CLAIM_MAX_USD, d.maxUsdPerClaim),
    maxTokensPerClaim,
    fixedPrices,
  }
}

/** Most liquid Base pair quoting `tokenAddress` as the base token, if liquid enough. */
export function pickMostLiquidBasePair(
  pairs: DexPair[] | null | undefined,
  tokenAddress: string,
  minLiquidityUsd: number,
): { price: number; liquidityUsd: number; pairAddress?: string } | null {
  const want = tokenAddress.toLowerCase()
  let best: { price: number; liquidityUsd: number; pairAddress?: string } | null = null
  for (const p of pairs ?? []) {
    if (p?.chainId !== "base" || p.baseToken?.address?.toLowerCase() !== want) continue
    const price = Number(p.priceUsd)
    const liquidityUsd = Number(p.liquidity?.usd ?? 0)
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(liquidityUsd)) continue
    if (!best || liquidityUsd > best.liquidityUsd) best = { price, liquidityUsd, pairAddress: p.pairAddress }
  }
  return best && best.liquidityUsd >= minLiquidityUsd ? best : null
}

/** Median USD price implied by recent live claims: usd(points) / tokens paid. */
export function referencePriceFromClaims(
  claims: Array<{ points_used: number | null; amount: number | string | null }>,
  usdForPoints: (points: number) => number,
): number | null {
  const implied = claims
    .map((c) => {
      const pts = Number(c.points_used)
      const amt = Number(c.amount)
      return pts > 0 && amt > 0 ? usdForPoints(pts) / amt : NaN
    })
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b)
  if (implied.length === 0) return null
  const mid = Math.floor(implied.length / 2)
  return implied.length % 2 ? implied[mid] : (implied[mid - 1] + implied[mid]) / 2
}

export function checkPriceDeviation(
  price: number,
  reference: number | null,
  cfg: Pick<ClaimPriceConfig, "maxDrop" | "maxRise">,
): { ok: true } | { ok: false; reason: string } {
  if (!(price > 0) || !Number.isFinite(price)) return { ok: false, reason: "invalid price" }
  if (reference === null) return { ok: true }
  if (price < reference * (1 - cfg.maxDrop)) return { ok: false, reason: `price ${price} is more than ${Math.round(cfg.maxDrop * 100)}% below recent claims (${reference})` }
  if (price > reference * cfg.maxRise) return { ok: false, reason: `price ${price} is more than ${cfg.maxRise}x recent claims (${reference})` }
  return { ok: true }
}

export function checkClaimCaps(
  symbol: string,
  usd: number,
  tokens: number,
  cfg: Pick<ClaimPriceConfig, "maxUsdPerClaim" | "maxTokensPerClaim">,
): { ok: true } | { ok: false; reason: string } {
  if (!(usd >= 0) || !(tokens >= 0) || !Number.isFinite(tokens)) return { ok: false, reason: "invalid amount" }
  if (usd > cfg.maxUsdPerClaim) return { ok: false, reason: `claim value $${usd.toFixed(4)} is over the $${cfg.maxUsdPerClaim} per-claim cap` }
  const cap = cfg.maxTokensPerClaim[symbol]
  if (cap === undefined) return { ok: false, reason: `no token cap configured for ${symbol}` }
  if (tokens > cap) return { ok: false, reason: `${tokens} ${symbol} is over the ${cap} per-claim cap` }
  return { ok: true }
}

export type SafePrice = { ok: true; price: number; source: "market" | "fixed" } | { ok: false; reason: string }

/** Resolve a payout price for one token, or a reason it is paused. Never falls back to a stale price. */
export async function resolveSafeClaimPrice(
  symbol: string,
  tokenAddress: string,
  cfg: ClaimPriceConfig,
  deps: {
    fetchPairs: (address: string) => Promise<DexPair[] | null>
    loadRecentClaims: (symbol: string, sinceIso: string) => Promise<Array<{ points_used: number | null; amount: number | string | null }>>
    usdForPoints: (points: number) => number
    now?: () => number
  },
): Promise<SafePrice> {
  const fixed = cfg.fixedPrices[symbol]
  if (fixed !== undefined) return { ok: true, price: fixed, source: "fixed" }
  let pairs: DexPair[] | null
  try {
    pairs = await deps.fetchPairs(tokenAddress)
  } catch {
    return { ok: false, reason: "price source unavailable" }
  }
  const best = pickMostLiquidBasePair(pairs, tokenAddress, cfg.minLiquidityUsd)
  if (!best) return { ok: false, reason: `no Base pair with at least $${cfg.minLiquidityUsd} liquidity` }
  let reference: number | null = null
  try {
    const since = new Date((deps.now?.() ?? Date.now()) - cfg.referenceWindowHours * 3_600_000).toISOString()
    reference = referencePriceFromClaims(await deps.loadRecentClaims(symbol, since), deps.usdForPoints)
  } catch {
    reference = null // reference is a second guard; liquidity + caps still apply
  }
  const dev = checkPriceDeviation(best.price, reference, cfg)
  if (!dev.ok) return dev
  return { ok: true, price: best.price, source: "market" }
}
