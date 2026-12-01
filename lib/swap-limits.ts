/** Swap slippage limits shared by the swap route, the toad agent and the confirm card. */
export const MAX_SLIPPAGE_BPS = 500 // 5%: anything higher is easy to sandwich
export const WARN_SLIPPAGE_BPS = 300 // 3%: the confirm card warns above this

/** Clamp a percent from the agent (null = 1%) to a safe bps value. */
export function agentSlippageBps(slippagePercent: number | null | undefined): number {
  const pct = typeof slippagePercent === "number" && Number.isFinite(slippagePercent) ? slippagePercent : 1
  return Math.min(Math.round(Math.max(pct, 0.05) * 100), MAX_SLIPPAGE_BPS)
}

/** Price impact (as a positive "% lost") that shows an amber warning. */
export const IMPACT_WARN_PCT = 3
/** Price impact at/above which the user must type TYPED_CONFIRM_WORD (red warning, never a hard block). */
export const IMPACT_CONFIRM_PCT = 15
export const TYPED_CONFIRM_WORD = "SWAP"

export type ImpactLevel = "ok" | "warn" | "severe" | "unknown"

/** priceImpactPct is negative when value is lost (router/spot convention). */
export function impactLevel(priceImpactPct: number | null | undefined): ImpactLevel {
  if (typeof priceImpactPct !== "number" || !Number.isFinite(priceImpactPct)) return "unknown"
  const lost = -priceImpactPct
  if (lost >= IMPACT_CONFIRM_PCT) return "severe"
  if (lost >= IMPACT_WARN_PCT) return "warn"
  return "ok"
}

/** True when the typed confirmation is satisfied (case-insensitive, trimmed). */
export function typedConfirmOk(input: string | null | undefined): boolean {
  return (input ?? "").trim().toUpperCase() === TYPED_CONFIRM_WORD
}

/**
 * KyberSwap MetaAggregationRouterV2 on Base. Every swap tx must target it and
 * every approval must name it as spender; anything else is rejected.
 */
export const KYBER_ROUTER_BASE = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5"
export function isPinnedRouter(addr: string | null | undefined): boolean {
  return typeof addr === "string" && addr.toLowerCase() === KYBER_ROUTER_BASE.toLowerCase()
}

/** A fresh build more than this much worse than the quote the user saw is re-shown, never signed. */
export const REQUOTE_TOLERANCE_BPS = 100

/** Compare the router's freshly built output to the amount the user was shown (both raw integer strings). */
export function compareBuildToShown(
  shownOutRaw: string | null | undefined,
  builtOutRaw: string | null | undefined,
  toleranceBps = REQUOTE_TOLERANCE_BPS,
): { ok: boolean; worseBps: number } {
  let shown: bigint
  let built: bigint
  try {
    shown = BigInt(shownOutRaw ?? "")
    built = BigInt(builtOutRaw ?? "")
  } catch {
    return { ok: false, worseBps: 10_000 }
  }
  if (shown <= 0n) return { ok: false, worseBps: 10_000 }
  if (built >= shown) return { ok: true, worseBps: 0 }
  const worseBps = Number(((shown - built) * 10_000n) / shown)
  return { ok: worseBps <= toleranceBps, worseBps }
}

const APPROVE_SELECTOR = "0x095ea7b3"
const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

/**
 * Check an unsigned swap bundle before it reaches the wallet:
 *  - the swap tx goes to the pinned Kyber router
 *  - an approval (if any) is `approve(KYBER_ROUTER_BASE, amount)` on the sell token, for no more than amountIn
 *  - nothing else is in the bundle, and no ETH is sent with an ERC-20 sell
 * Returns an error message, or null when the bundle is safe to sign.
 */
export function validateSwapTxs(
  txs: Array<{ to: string; data: string; value?: string }> | null | undefined,
  expected: { sellToken: string; amountInRaw: string },
): string | null {
  if (!Array.isArray(txs) || txs.length === 0) return "The router returned nothing to sign."
  if (txs.length > 2) return "Unexpected transactions in the swap bundle. Nothing was signed."
  const sell = expected.sellToken.toLowerCase()
  const sellIsNative = sell === NATIVE
  let amountIn: bigint
  try {
    amountIn = BigInt(expected.amountInRaw)
  } catch {
    return "Swap amount is malformed. Nothing was signed."
  }
  const swap = txs[txs.length - 1]
  if (!isPinnedRouter(swap?.to)) return "Swap target is not the KyberSwap router. Nothing was signed."
  let value = 0n
  try {
    value = BigInt(swap.value && swap.value !== "0x" ? swap.value : "0")
  } catch {
    return "Swap value is malformed. Nothing was signed."
  }
  if (!sellIsNative && value !== 0n) return "This swap tried to send ETH with a token sale. Nothing was signed."
  if (sellIsNative && value > amountIn) return "This swap asks for more ETH than you chose. Nothing was signed."
  if (txs.length === 2) {
    const ap = txs[0]
    const data = (ap?.data ?? "").toLowerCase()
    if (sellIsNative || ap?.to?.toLowerCase() !== sell) return "Approval is not for the token you are selling. Nothing was signed."
    if (!data.startsWith(APPROVE_SELECTOR) || data.length !== 10 + 128) return "First transaction is not a plain approval. Nothing was signed."
    const spender = "0x" + data.slice(10 + 24, 10 + 64)
    if (!isPinnedRouter(spender)) return "Approval spender is not the KyberSwap router. Nothing was signed."
    const amt = BigInt("0x" + data.slice(10 + 64))
    if (amt > amountIn) return "Approval is larger than the swap amount. Nothing was signed."
    if (ap.value && BigInt(ap.value === "0x" ? "0" : ap.value) !== 0n) return "Approval must not send ETH. Nothing was signed."
  }
  return null
}

/**
 * Price impact in percent (negative = value lost) from the USD value of each leg
 * (router marking when present, spot price otherwise). Null when a leg can't be priced.
 */
export function impactFromLegs(inUsd: number | null | undefined, outUsd: number | null | undefined): number | null {
  if (!inUsd || !outUsd || !(inUsd > 0) || !(outUsd > 0)) return null
  return ((outUsd - inUsd) / inUsd) * 100
}
