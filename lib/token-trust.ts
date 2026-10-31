/**
 * One source of truth for "is this token verified" and "how loud is the warning".
 * Client-safe (no server imports) so every surface renders the same badge.
 *
 * Verified = curated registry in base-tokens.ts (TOBY, TABOSHI, PATIENCE,
 * ETH/WETH, USDC and the other majors we already trust). Nothing else.
 */
import { BASE_TOKENS, NATIVE_ETH } from './base-tokens'

const VERIFIED = new Set<string>([
  NATIVE_ETH.toLowerCase(),
  ...Object.values(BASE_TOKENS).map((t) => t.address.toLowerCase()),
])

export function isVerifiedToken(address?: string | null): boolean {
  return !!address && VERIFIED.has(address.toLowerCase())
}

export function verifiedTokenList(): { symbol: string; address: string }[] {
  return Object.values(BASE_TOKENS).map((t) => ({ symbol: t.symbol, address: t.address }))
}

export type WarningTier = 'none' | 'caution' | 'danger'
export type TokenTrust = { verified: boolean; tier: WarningTier; reasons: string[] }

const DANGER_RE = /honeypot|cannot sell|high (sell |buy )?tax|extremely low liquidity|scam|fake valuation/i
const CAUTION_RE = /low liquidity|no liquidity|new tokens?|days? old|less than a day|price swung|no 24h|almost no 24h|single point|not in the verified registry|possible spam|stale/i

/**
 * Tier a token from the existing safety signals (risk level, safety-check
 * warnings, wallet spam flag). Unverified alone is never "danger".
 */
export function tokenTrust(input: {
  address?: string | null
  verified?: boolean
  riskLevel?: string | null
  warnings?: string[] | null
  suspicious?: boolean
  symbol?: string
}): TokenTrust {
  const verified = input.verified ?? isVerifiedToken(input.address)
  const warnings = (input.warnings ?? []).filter(Boolean)
  const sym = input.symbol ? `${input.symbol}: ` : ''
  const reasons: string[] = []
  let tier: WarningTier = 'none'
  const bump = (t: WarningTier) => {
    if (t === 'danger' || (t === 'caution' && tier === 'none')) tier = t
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
  if (!verified && tier === 'none') {
    reasons.push('Not in the verified registry — confirm the contract address.')
    bump('caution')
  }
  return { verified, tier, reasons: reasons.map((r) => sym + r).filter((r, i, a) => a.indexOf(r) === i) }
}

/** Swaps involving an unverified or flagged token need an explicit acknowledgement. */
export function needsAcknowledge(...trusts: TokenTrust[]): boolean {
  return trusts.some((t) => !t.verified || t.tier !== 'none')
}
