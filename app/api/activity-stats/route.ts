import { isInternalRequest } from "@/lib/internal-auth"
import { type NextRequest, NextResponse } from "next/server"
import { supabase } from "@/lib/database"

// Lightweight analytics summary over the unified activity_events table.
// Returns totals by category, by event_type, and a recent-events feed.
// Optional ?days=7 window (default 30, max 365) and ?limit=20 for the feed.
export async function GET(req: NextRequest) {
  // Per-event fid/wallet data: operators only (internal secret). No app page calls this.
  if (!isInternalRequest(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    const { searchParams } = new URL(req.url)
    const days = Math.min(Math.max(Number.parseInt(searchParams.get("days") || "30", 10) || 30, 1), 365)
    const limit = Math.min(Math.max(Number.parseInt(searchParams.get("limit") || "20", 10) || 20, 1), 100)
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

    // Pull rows in the window (capped) for aggregation. For very high volume this
    // should move to a SQL aggregate/materialized view, but this is fine to start.
    const { data: rows, error } = await supabase
      .from("activity_events")
      .select("category, event_type, fid, wallet_address, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(5000)

    if (error) {
      console.error("[v0] activity-stats query error:", error.message)
      return NextResponse.json({ error: "Failed to load activity stats" }, { status: 500 })
    }

    const byCategory: Record<string, number> = {}
    const byEventType: Record<string, number> = {}
    const uniqueFids = new Set<number>()
    const uniqueWallets = new Set<string>()

    for (const r of rows || []) {
      byCategory[r.category] = (byCategory[r.category] || 0) + 1
      byEventType[r.event_type] = (byEventType[r.event_type] || 0) + 1
      if (r.fid != null) uniqueFids.add(r.fid)
      if (r.wallet_address) uniqueWallets.add(r.wallet_address)
    }

    return NextResponse.json({
      windowDays: days,
      totalEvents: rows?.length ?? 0,
      uniqueUsers: uniqueFids.size,
      uniqueWallets: uniqueWallets.size,
      byCategory,
      byEventType,
      recent: (rows || []).slice(0, limit),
      note: (rows?.length ?? 0) >= 5000 ? "Result capped at 5000 rows; narrow the window for exact totals." : undefined,
    })
  } catch (e) {
    console.error("[v0] activity-stats error:", e instanceof Error ? e.message : e)
    return NextResponse.json({ error: "Unexpected error" }, { status: 500 })
  }
}
