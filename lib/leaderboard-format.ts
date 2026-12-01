/** Leaderboard display helpers. No imports: tests load this file directly. */

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/** "just now" (<5m), "12m ago", "3h ago", "2d ago", then a short date. "—" when unknown. */
export function formatLastActive(timestamp: string | null | undefined, now: number = Date.now()): string {
  if (!timestamp) return "—"
  const t = new Date(timestamp).getTime()
  if (!Number.isFinite(t)) return "—"
  const diff = Math.max(0, now - t)
  if (diff < 5 * MIN) return "just now"
  if (diff < HOUR) return `${Math.floor(diff / MIN)}m ago`
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

/** "45m", "2h", "10h 5m". Missing or bad values read as 0m. */
export function formatPlayTime(minutes: number | null | undefined): string {
  const m = Math.max(0, Math.round(Number(minutes) || 0))
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest ? `${h}h ${rest}m` : `${h}h`
}

/**
 * The stored streak only resets on the next visit, so a toad who left weeks ago still
 * carries their old number. A streak is alive only if they were active in the last 48h.
 */
export function liveStreakDays(streakDays: number | null | undefined, lastActive: string | null | undefined, now: number = Date.now()): number {
  const s = Math.max(0, Math.floor(Number(streakDays) || 0))
  if (!s || !lastActive) return 0
  const t = new Date(lastActive).getTime()
  if (!Number.isFinite(t)) return 0
  return now - t <= 2 * DAY ? s : 0
}
