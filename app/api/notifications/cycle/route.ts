import { type NextRequest, NextResponse } from "next/server"
import { authorizeNotificationSender } from "@/lib/notification-auth"
import { cycleNotificationsMaySendLive, dispatchCycleNotification } from "@/lib/cycle-notify"
import { liveCycleState, selectCycleNotificationJob } from "@/lib/tournament-cycles"
import { loadTournamentCycles, recordCycleFinalResults } from "@/lib/tournament-cycle-store"

export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function GET(request: NextRequest) {
  const denied = authorizeNotificationSender(request)
  if (denied) return denied

  const url = new URL(request.url)
  const previewOnly = url.searchParams.get("preview") === "1" || !cycleNotificationsMaySendLive()
  const now = Date.now()
  const loaded = await loadTournamentCycles()
  const jobs = loaded.cycles
    .map((cycle) => {
      const kind = selectCycleNotificationJob(cycle, now)
      if (!kind) return null
      return { cycle, kind, state: liveCycleState(cycle, now) }
    })
    .filter(Boolean) as Array<{
    cycle: (typeof loaded.cycles)[number]
    kind: "start" | "end" | "reminder"
    state: ReturnType<typeof liveCycleState>
  }>

  const ended = loaded.cycles.filter((cycle) => now >= Date.parse(cycle.endsAt))

  if (previewOnly) {
    const previews = []
    for (const job of jobs) {
      previews.push(await dispatchCycleNotification({ cycle: job.cycle, event: job.kind, now, dryRun: true }))
    }
    return NextResponse.json({
      preview: true,
      live: false,
      source: loaded.source,
      reason: jobs.length === 0 ? "no cycle notification due" : "dry-run: live cycle notifications are disabled",
      jobs: previews,
    })
  }

  const results = []
  for (const job of jobs) {
    results.push(await dispatchCycleNotification({ cycle: job.cycle, event: job.kind, now }))
  }

  const recorded = []
  for (const cycle of ended) {
    recorded.push({ cycleNumber: cycle.cycleNumber, ...(await recordCycleFinalResults(cycle)) })
  }

  return NextResponse.json({ preview: false, live: true, source: loaded.source, results, recorded })
}

export async function POST(request: NextRequest) {
  return GET(request)
}
