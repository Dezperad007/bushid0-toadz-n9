import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getRecentRuns } from "@/lib/notification-run-log"
import { pickDailyMessage, DAILY_MESSAGES, LORE_RIDDLES } from "@/lib/toby-lore"

export const dynamic = "force-dynamic"

// GET /api/notification-debug -- read-only health check for the daily job.
export async function GET() {
  const neynarKey = process.env.NEYNAR_API_KEY
  const baseKey = process.env.BASE_NOTIFICATIONS_API_KEY
  const appUrl = process.env.BASE_APP_URL || process.env.NEXT_PUBLIC_BASE_URL

  const debug: Record<string, any> = {
    timestamp: new Date().toISOString(),
    schedule: "Daily at 15:00 UTC (see vercel.json)",
    todaysMessage: pickDailyMessage(),
    contentPool: { dailyMessages: DAILY_MESSAGES.length, shareRiddles: LORE_RIDDLES.length },
    environment: {
      NEYNAR_API_KEY: neynarKey ? "SET" : "MISSING",
      BASE_NOTIFICATIONS_API_KEY: baseKey ? "SET" : "MISSING",
      APP_URL: appUrl || "NOT SET",
      CRON_SECRET: process.env.CRON_SECRET ? "SET" : "NOT SET (manual test sends disabled)",
      BLOB_READ_WRITE_TOKEN: process.env.BLOB_READ_WRITE_TOKEN ? "SET" : "NOT SET (run history disabled)",
    },
    audience: {},
    recentRuns: [],
    recommendations: [] as string[],
  }

  // Farcaster subscribers, as Neynar sees them.
  if (neynarKey) {
    try {
      const res = await fetch("https://api.neynar.com/v2/farcaster/frame/notification_tokens?limit=100", {
        headers: { "x-api-key": neynarKey },
      })
      const json = await res.json().catch(() => ({}))
      const tokens = json?.notification_tokens || []
      debug.audience.neynar = {
        ok: res.ok,
        status: res.status,
        enabledOnFirstPage: tokens.filter((t: any) => t.status === "enabled").length,
        hasMore: Boolean(json?.next?.cursor),
      }
    } catch (err: any) {
      debug.audience.neynar = { ok: false, error: err.message }
    }
  }

  // Base App subscribers, as the Base Dashboard sees them.
  if (baseKey && appUrl) {
    try {
      const params = new URLSearchParams({ app_url: appUrl, notification_enabled: "true", limit: "500" })
      const res = await fetch(`https://dashboard.base.org/api/v1/notifications/app/users?${params}`, {
        headers: { "x-api-key": baseKey },
      })
      const json = await res.json().catch(() => ({}))
      debug.audience.baseDashboard = {
        ok: res.ok,
        status: res.status,
        optedIn: (json?.users || []).length,
        hasMore: Boolean(json?.nextCursor),
      }
    } catch (err: any) {
      debug.audience.baseDashboard = { ok: false, error: err.message }
    }
  }

  // Locally stored tokens (legacy Base App token protocol).
  try {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const { count } = await supabase
      .from("notification_tokens")
      .select("*", { count: "exact", head: true })
      .eq("enabled", true)
    debug.audience.storedTokens = count ?? 0
  } catch (err: any) {
    debug.audience.storedTokens = { error: err.message }
  }

  debug.recentRuns = await getRecentRuns(14)

  if (!neynarKey) debug.recommendations.push("Set NEYNAR_API_KEY to reach Farcaster users.")
  if (!baseKey) debug.recommendations.push("Set BASE_NOTIFICATIONS_API_KEY to reach Base App users.")
  if (!process.env.CRON_SECRET) {
    debug.recommendations.push(
      "Set CRON_SECRET so you can test with: curl -X POST -H 'Authorization: Bearer <CRON_SECRET>' <app>/api/daily-notifications",
    )
  }
  if (debug.recentRuns.length === 0) {
    debug.recommendations.push("No runs recorded yet. After the next 15:00 UTC cron (or a manual send) a run will appear here.")
  } else {
    const last = debug.recentRuns[0]
    const ageHours = (Date.now() - new Date(last.ranAt).getTime()) / 3_600_000
    if (ageHours > 30) {
      debug.recommendations.push(
        `Last run was ${Math.round(ageHours)}h ago. Check Vercel > Project > Settings > Cron Jobs to confirm the schedule is enabled on production.`,
      )
    }
  }

  return NextResponse.json(debug)
}
