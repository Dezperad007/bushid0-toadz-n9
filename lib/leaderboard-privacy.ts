/**
 * What the public leaderboard may show about other people (incl. dripCount, a bare
 * claim count with no amounts). Wallet addresses,
 * holdings, claims and activity counts are financial or linkable data: they are
 * only returned for the caller's own verified row (?me=1) and to trusted
 * in-process server calls. No imports: tests load this file directly.
 */

export const PUBLIC_LEADERBOARD_FIELDS = [
  "fid",
  "username",
  "displayName",
  "pfpUrl",
  "points",
  "rank",
  "lastActive",
  "streakDays",
  "gamesPlayed",
  "totalScore",
  "highScore",
  "treasuresFound",
  "timePlayedMinutes",
  "items",
  // Number of claims ("Drips"): a count only, never amounts, tokens or tx details.
  "dripCount",
  "isCurrentUser",
] as const

export type PublicLeaderboardField = (typeof PUBLIC_LEADERBOARD_FIELDS)[number]

/** Fields that must never appear on someone else's public row. */
export const PRIVATE_LEADERBOARD_FIELDS = [
  "walletAddress",
  "custodyAddress",
  "tobyHoldings",
  "claimedTokens",
  "transactions",
  "activities",
  "availablePoints",
] as const

export function toPublicLeaderboardRow<T extends Record<string, any>>(row: T): Partial<T> {
  const out: Record<string, unknown> = {}
  for (const key of PUBLIC_LEADERBOARD_FIELDS) {
    if (row[key] !== undefined) out[key] = row[key]
  }
  return out as Partial<T>
}
