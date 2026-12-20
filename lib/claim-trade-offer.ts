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
  reasons: string[]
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
  const reasons: string[] = []
  const sellUsd = Number.isFinite(quote.sellUsd) ? quote.sellUsd : 0
  const buyUsd = Number.isFinite(quote.buyUsd) ? quote.buyUsd : 0
  const gasUsd = Number.isFinite(quote.gasUsd) ? quote.gasUsd : 0
  const claimUsd = typeof quote.claimUsd === "number" && Number.isFinite(quote.claimUsd) ? quote.claimUsd : null

  const level = impactBand(quote.priceImpactPct)
  if (level === "severe" && quote.priceImpactPct !== null) {
    reasons.push(`This trade would lose about ${Math.abs(quote.priceImpactPct).toFixed(1)}% of value to thin liquidity.`)
  } else if (level === "warn" && quote.priceImpactPct !== null) {
    reasons.push(`Price impact is about ${Math.abs(quote.priceImpactPct).toFixed(1)}%, above the ${IMPACT_WARN_PCT}% warning line.`)
  } else if (level === "unknown") {
    reasons.push("Price impact could not be measured for this thin pair.")
  }

  if (sellUsd > 0 && buyUsd > 0 && buyUsd < sellUsd * CLAIM_TRADE_KEEP_VALUE_RATIO) {
    const lostPct = ((sellUsd - buyUsd) / sellUsd) * 100
    reasons.push(`You would receive about $${buyUsd.toFixed(3)} for tokens marked around $${sellUsd.toFixed(3)} (${lostPct.toFixed(0)}% less).`)
  }

  if (buyUsd > 0 && gasUsd >= buyUsd) {
    reasons.push(`The network fee (~$${gasUsd.toFixed(3)}) is as large as or larger than what you would receive (~$${buyUsd.toFixed(3)}).`)
  }

  if (claimUsd !== null && claimUsd > 0 && buyUsd > 0 && buyUsd < claimUsd * 0.5) {
    reasons.push(
      `The claim was marked around $${claimUsd.toFixed(3)}, but this trade would return about $${buyUsd.toFixed(3)} at the live market.`,
    )
  }

  if (reasons.length === 0 && sellUsd <= 0 && buyUsd <= 0) {
    reasons.push("This pair has very thin liquidity, so the live amounts can move sharply.")
  }

  return { keepSuggested: reasons.length > 0, reasons }
}

export function claimTradeTargetLabel(symbol: ClaimTradeTarget): string {
  if (symbol === "TOBY") return "TOBY 🟦"
  if (symbol === "TABOSHI") return "TABOSHI 🍃"
  return "PATIENCE 🔺"
}
