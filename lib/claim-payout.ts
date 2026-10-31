/** Client-safe payout rule shared by the claim route and the confirm modal. */
export const CLAIM_USD_PER_500 = { standard: 0.03, BUSHID0TOADZ7: 0.17 } as const

/** USD value a claim pays out for `points`, by token (prices are read from DexScreener at payout). */
export function targetUsdForPoints(symbol: string, points: number): number {
  const per500 = symbol === "BUSHID0TOADZ7" ? CLAIM_USD_PER_500.BUSHID0TOADZ7 : CLAIM_USD_PER_500.standard
  return (points / 500) * per500
}
