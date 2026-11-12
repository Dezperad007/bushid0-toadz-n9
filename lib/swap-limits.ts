/** Swap slippage limits shared by the swap route, the toad agent and the confirm card. */
export const MAX_SLIPPAGE_BPS = 500 // 5%: anything higher is easy to sandwich
export const WARN_SLIPPAGE_BPS = 300 // 3%: the confirm card warns above this

/** Clamp a percent from the agent (null = 1%) to a safe bps value. */
export function agentSlippageBps(slippagePercent: number | null | undefined): number {
  const pct = typeof slippagePercent === "number" && Number.isFinite(slippagePercent) ? slippagePercent : 1
  return Math.min(Math.round(Math.max(pct, 0.05) * 100), MAX_SLIPPAGE_BPS)
}
