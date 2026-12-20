/**
 * Optional post-claim trade offer: when a rune claim pays BUSHID0TOADZ7, the
 * user may transform that drip into TOBY, TABOSHI, or PATIENCE. Nothing here
 * signs or sends a trade.
 *
 * Pure module (no imports) so node tests can load it directly.
 */

export const CLAIM_TRADE_SOURCE = "BUSHID0TOADZ7" as const
export const CLAIM_TRADE_TARGETS = ["TOBY", "TABOSHI", "PATIENCE"] as const
export type ClaimTradeTarget = (typeof CLAIM_TRADE_TARGETS)[number]

/** Slippage for this thin community-coin pair. Still under the 5% cap. */
export const CLAIM_TRADE_SLIPPAGE_BPS = 300

/** Keep is suggested when the received USD is below this share of the sold USD. */
export const CLAIM_TRADE_KEEP_VALUE_RATIO = 0.7

/** Matches lib/swap-limits IMPACT_WARN_PCT / IMPACT_CONFIRM_PCT. */
const IMPACT_WARN_PCT = 3
const IMPACT_CONFIRM_PCT = 15

export function isBushid7Claim(symbol?: string | null): boolean {
  if (!symbol) return false
  const key = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")
  return key.startsWith("BUSHID")
}

export function isClaimTradeTarget(symbol?: string | null): symbol is ClaimTradeTarget {
  if (!symbol) return false
  return (CLAIM_TRADE_TARGETS as readonly string[]).includes(symbol.trim().toUpperCase())
}

/** Human amount for the quote API, without scientific notation. */
export function claimSellAmount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0"
  return tokens.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 18 })
}

export function shouldOfferClaimTrade(input: {
  symbol?: string | null
  tokens?: number | null
  live?: boolean | null
}): boolean {
  if (!isBushid7Claim(input.symbol)) return false
  if (input.live === false) return false
  return typeof input.tokens === "number" && Number.isFinite(input.tokens) && input.tokens > 0
}

export type ClaimTradeQuoteView = {
  sellUsd: number
  buyUsd: number
  gasUsd: number
  priceImpactPct: number | null
  claimUsd?: number | null
}

export type ClaimTradeAdvice = {
  keepSuggested: boolean
  /** One calm sentence for the quote card. Empty when the trade looks fair. */
  summary: string
}

function impactBand(priceImpactPct: number | null): "ok" | "warn" | "severe" | "unknown" {
  if (typeof priceImpactPct !== "number" || !Number.isFinite(priceImpactPct)) return "unknown"
  const lost = -priceImpactPct
  if (lost >= IMPACT_CONFIRM_PCT) return "severe"
  if (lost >= IMPACT_WARN_PCT) return "warn"
  return "ok"
}

/**
 * Decide whether the quote is costly enough that keeping BUSHID0TOADZ7 is the
 * quieter path. The trade stays available; this only changes the copy.
 */
export function assessClaimTradeQuote(quote: ClaimTradeQuoteView): ClaimTradeAdvice {
  const sellUsd = Number.isFinite(quote.sellUsd) ? quote.sellUsd : 0
  const buyUsd = Number.isFinite(quote.buyUsd) ? quote.buyUsd : 0
  const gasUsd = Number.isFinite(quote.gasUsd) ? quote.gasUsd : 0
  const claimUsd = typeof quote.claimUsd === "number" && Number.isFinite(quote.claimUsd) ? quote.claimUsd : null
  const level = impactBand(quote.priceImpactPct)
  const lostMostClaim = claimUsd !== null && claimUsd > 0 && buyUsd > 0 && buyUsd < claimUsd * 0.5
  const feeEatsOutput = buyUsd > 0 && gasUsd >= buyUsd
  const thinValue = sellUsd > 0 && buyUsd > 0 && buyUsd < sellUsd * CLAIM_TRADE_KEEP_VALUE_RATIO
  const costlyImpact = level === "warn" || level === "severe" || level === "unknown"
  const unpriced = sellUsd <= 0 && buyUsd <= 0

  const keepSuggested = lostMostClaim || feeEatsOutput || thinValue || costlyImpact || unpriced
  if (!keepSuggested) return { keepSuggested: false, summary: "" }

  if (lostMostClaim && claimUsd !== null) {
    const live = sellUsd > 0 ? sellUsd : buyUsd
    return {
      keepSuggested: true,
      summary: `Claim mark is $${claimUsd.toFixed(3)}. Live market for this drip is about $${live.toFixed(3)}, and this trade would return about $${buyUsd.toFixed(3)}. Keeping BUSHID0TOADZ7 is the quieter choice.`,
    }
  }
  if (feeEatsOutput) {
    return {
      keepSuggested: true,
      summary: `The network fee (~$${gasUsd.toFixed(3)}) is about as large as what you would receive (~$${buyUsd.toFixed(3)}). Keeping BUSHID0TOADZ7 is the quieter choice.`,
    }
  }
  return {
    keepSuggested: true,
    summary: "This pair is thin, so the live amounts can move sharply. Keeping BUSHID0TOADZ7 is the quieter choice.",
  }
}

export function claimTradeTargetLabel(symbol: ClaimTradeTarget): string {
  if (symbol === "TOBY") return "TOBY 🟦"
  if (symbol === "TABOSHI") return "TABOSHI 🍃"
  return "PATIENCE 🔺"
}
