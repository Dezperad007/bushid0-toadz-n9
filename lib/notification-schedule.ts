/**
 * Daily notifications go out at 9 AM America/New_York all year.
 *
 * Vercel cron schedules are UTC-only, so vercel.json runs the job at both
 * 13:00 UTC (9 AM EDT, summer) and 14:00 UTC (9 AM EST, winter). Only the run
 * whose New York local hour is 9 sends; the other one skips. Even on the
 * DST-change days exactly one of the two lands on 9 AM local time.
 * (Same-day dedupe in the run log and Neynar's per-day UUID stay as backups.)
 */
export const SEND_HOUR_ET = 9

export function easternHour(date: Date = new Date()): number {
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    hourCycle: "h23",
  }).format(date)
  return Number.parseInt(hour, 10)
}

export function isEasternSendHour(date: Date = new Date()): boolean {
  return easternHour(date) === SEND_HOUR_ET
}
