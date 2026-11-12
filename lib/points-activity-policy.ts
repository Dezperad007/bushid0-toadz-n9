/**
 * Which point activities a signed-in user may ask for through /api/auth/points.
 * Everything else (one-time bonuses, referral credits, resets, auth records) is
 * awarded only by trusted server code, never because a client sent the name.
 */
export const CLIENT_AWARDABLE_ACTIVITIES = ["daily_login", "market_refresh", "app_share"] as const
export type ClientAwardableActivity = (typeof CLIENT_AWARDABLE_ACTIVITIES)[number]

export function isClientAwardableActivity(value: unknown): value is ClientAwardableActivity {
  return typeof value === "string" && (CLIENT_AWARDABLE_ACTIVITIES as readonly string[]).includes(value)
}
