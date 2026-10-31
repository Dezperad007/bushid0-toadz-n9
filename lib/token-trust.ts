/**
 * One source of truth for "is this token verified" and "how loud is the warning".
 * Client-safe (no server imports) so every surface renders the same badge.
 *
 * Verified = externally recognized: listed on Coinbase, or on 2+ of
 * Coinbase / CoinGecko / CoinMarketCap / DexScreener (token profile).
 * Partially listed = exactly 1 source. Unverified = 0. Listing data comes from
 * lib/token-verification.ts (server) or /api/tokens/verify (client).
 */
import { BASE_TOKENS, NATIVE_ETH } from './base-tokens'

// Official contract per curated symbol, to catch look-alikes (e.g. a 2nd "TABOSHI").
const OFFICIAL_BY_SYMBOL = new Map<string, string>(
  Object.values(BASE_TOKENS).map((t) => [t.symbol.toUpperCase(), t.address.toLowerCase()]),
)

/** If `symbol` is a curated symbol but `address` isn't its official contract, returns the official address. */
export function lookalikeOf(symbol?: string | null, address?: string | null): string | null {
  if (!symbol || !address) return null
  const official = OFFICIAL_BY_SYMBOL.get(symbol.replace(/^\$/, '').trim().toUpperCase())
  const a = address.toLowerCase()
  if (!official || official === a || a === NATIVE_ETH.toLowerCase()) return null
  return official
}

export type Listing = {
  coinbase: boolean | null
  coingecko: boolean | null
  cmc: boolean | null // null = not checked (no CMC_API_KEY)
  dexscreener: boolean | null
}
export type ListingLevel = 'verified' | 'partial' | 'unverified' | 'pending'

export const SOURCE_LABELS: Record<keyof Listing, string> = {
  coinbase: 'Coinbase',
  cmc: 'CMC',
  coingecko: 'CoinGecko',
  dexscreener: 'DexScreener',
}

export function listingLevel(l?: Listing | null): ListingLevel {
  if (!l) return 'pending'
  const n = (Object.keys(SOURCE_LABELS) as (keyof Listing)[]).filter((k) => l[k] === true).length
  if (l.coinbase === true || n >= 2) return 'verified'
  return n === 1 ? 'partial' : 'unverified'
}

export function listingSummary(l?: Listing | null): string {
  if (!l) return 'Listing check pending'
  return (Object.keys(SOURCE_LABELS) as (keyof Listing)[])
    .map((k) => `${SOURCE_LABELS[k]} ${l[k] === true ? '✓' : l[k] === false ? '✗' : '–'}`)
    .join(' · ')
}

export type WarningTier = 'none' | 'caution' | 'danger'
export type TokenTrust = {
  verified: boolean
  level: ListingLevel
  listing?: Listing | null
  tier: WarningTier
  reasons: string[]
}

const DANGER_RE = /honeypot|cannot sell|high (sell |buy )?tax|extremely low liquidity|scam|fake valuation/i
const CAUTION_RE = /low liquidity|no liquidity|new tokens?|days? old|less than a day|price swung|no 24h|almost no 24h|single point|not listed|not the official|listed on only|possible spam|stale/i

/**
 * Tier a token from the existing safety signals (risk level, safety-check
 * warnings, wallet spam flag). Unverified alone is never "danger".
 */
export function tokenTrust(input: {
  address?: string | null
  /** @deprecated curated-registry flag; no longer counts as verified */
  verified?: boolean
  listing?: Listing | null
  riskLevel?: string | null
  warnings?: string[] | null
  suspicious?: boolean
  symbol?: string
}): TokenTrust {
  const level = listingLevel(input.listing)
  const verified = level === 'verified'
  const warnings = (input.warnings ?? []).filter(Boolean)
  const sym = input.symbol ? `${input.symbol}: ` : ''
  const reasons: string[] = []
  let tier: WarningTier = 'none'
  const bump = (t: WarningTier) => {
    if (t === 'danger' || (t === 'caution' && tier === 'none')) tier = t
  }

  const official = lookalikeOf(input.symbol, input.address)
  if (official) {
    reasons.push(
      `Not the official ${input.symbol!.toUpperCase()} — look-alike token. Official contract is ${official.slice(0, 6)}…${official.slice(-4)}.`,
    )
    bump('caution')
  }
  if (input.suspicious) {
    reasons.push('Flagged as possible spam / honeypot (airdropped, no real price, or fake valuation).')
    bump('danger')
  }
  if (input.riskLevel === 'dangerous') {
    reasons.push('Safety check rates this token dangerous.')
    bump('danger')
  } else if (input.riskLevel === 'risky' || input.riskLevel === 'unknown') {
    reasons.push(input.riskLevel === 'unknown' ? 'No market data — risk unknown.' : 'Safety check rates this token risky.')
    bump(verified ? 'caution' : input.riskLevel === 'unknown' ? 'danger' : 'caution')
  }
  for (const w of warnings) {
    if (/not in the verified registry/i.test(w)) continue // shown as the Unverified label instead
    if (DANGER_RE.test(w) && !verified) bump('danger')
    else if (CAUTION_RE.test(w) || DANGER_RE.test(w)) bump('caution')
    else continue
    reasons.push(w)
  }
  if (level === 'partial') {
    const src = (Object.keys(SOURCE_LABELS) as (keyof Listing)[]).find((k) => input.listing?.[k] === true)
    reasons.push(`Listed on only one source (${src ? SOURCE_LABELS[src] : '?'}) — confirm the contract address.`)
    bump('caution')
  } else if (level === 'unverified') {
    reasons.push('Not listed on Coinbase, CoinGecko, CMC or DexScreener — confirm the contract address.')
    bump('caution')
  }
  return { verified, level, listing: input.listing ?? null, tier, reasons: reasons.map((r) => sym + r).filter((r, i, a) => a.indexOf(r) === i) }
}

/** Swaps involving a not-fully-verified or flagged token need an explicit acknowledgement. */
export function needsAcknowledge(...trusts: TokenTrust[]): boolean {
  return trusts.some((t) => !t.verified || t.tier !== 'none')
}
