import { createHash } from "crypto"
import { type NextRequest, NextResponse } from "next/server"
import { authorizeNotificationSender } from "@/lib/notification-auth"
import { publishNeynarNotification } from "@/lib/neynar-notifications"
import { sendBaseAppNotifications } from "@/lib/base-app-notifications"
import { sendDailyWebPush } from "@/lib/web-push-server"
import {
  clipNotificationText,
  cycleNotificationCopy,
  liveCycleState,
  selectCycleNotificationJob,
} from "@/lib/tournament-cycles"
import { loadTournamentCycles, stampCycleNotification } from "@/lib/tournament-cycle-store"

export const dynamic = "force-dynamic"
export const maxDuration = 60

function cycleUuid(seasonYear: number, cycleNumber: number, kind: string, stamp: string): string {
  const h = createHash("sha1").update(`bushido-toadz-cycle:${seasonYear}:${cycleNumber}:${kind}:${stamp}`).digest("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** Live sends stay off unless the owner opts in on production. Preview, local, and tests never broadcast. */
function cycleNotificationsMaySendLive(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CYCLE_NOTIFICATIONS_LIVE !== "1") return false
  if (env.NODE_ENV === "test") return false
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "production") return false
  return true
}

async function sendCycleBroadcast(title: string, body: string, targetUrl: string, uuid: string) {
  const neynarTitle = clipNotificationText(title, 32)
  const neynarBody = clipNotificationText(body, 128)
  const [neynar, baseTokens, webPush] = await Promise.all([
    publishNeynarNotification(process.env.NEYNAR_API_KEY, {
      target_fids: [],
      notification: { title: neynarTitle, body: neynarBody, target_url: targetUrl, uuid },
    }).catch((err) => ({ ok: false, queued: false, error: err?.message || "Neynar threw" })),
    sendBaseAppNotifications({
      title: neynarTitle,
      body: neynarBody,
      targetUrl,
      notificationId: uuid,
    }).catch((err) => ({ attempted: 0, successful: 0, invalid: 0, rateLimited: 0, errors: [err?.message || "threw"] })),
    sendDailyWebPush({ title, body, url: targetUrl, tag: `bt-cycle-${uuid}` }, Date.now() + 45_000).catch((err) => ({
      configured: false,
      audience: 0,
      sent: 0,
      failed: 0,
      removed: 0,
      skipped: 0,
      error: err?.message || "web push threw",
    })),
  ])
  return { neynar, baseTokens, webPush }
}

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
      return { cycle, kind, copy: cycleNotificationCopy(kind, cycle, now), state: liveCycleState(cycle, now) }
    })
    .filter(Boolean) as Array<{
    cycle: (typeof loaded.cycles)[number]
    kind: "start" | "end" | "reminder"
    copy: ReturnType<typeof cycleNotificationCopy>
    state: ReturnType<typeof liveCycleState>
  }>

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

  if (previewOnly || jobs.length === 0) {
    return NextResponse.json({
      preview: true,
      live: false,
      source: loaded.source,
      reason: jobs.length === 0 ? "no cycle notification due" : "dry-run: live cycle notifications are disabled",
      jobs: jobs.map((job) => ({
        kind: job.kind,
        cycleNumber: job.cycle.cycleNumber,
        seasonYear: job.cycle.seasonYear,
        title: job.copy.title,
        body: job.copy.body,
        targetUrl: `${baseUrl}${job.copy.targetPath}`,
      })),
    })
  }

  const results = []
  for (const job of jobs) {
    const targetUrl = `${baseUrl}${job.copy.targetPath}`
    const stampKey = job.kind === "reminder" ? new Date(now).toISOString().slice(0, 10) : job.kind
    const uuid = cycleUuid(job.cycle.seasonYear, job.cycle.cycleNumber, job.kind, stampKey)
    const channels = await sendCycleBroadcast(job.copy.title, job.copy.body, targetUrl, uuid)
    const stamped = await stampCycleNotification(job.cycle, job.kind)
    results.push({
      kind: job.kind,
      cycleNumber: job.cycle.cycleNumber,
      stamped,
      channels,
    })
  }

  return NextResponse.json({ preview: false, live: true, source: loaded.source, results })
}

export async function POST(request: NextRequest) {
  return GET(request)
}
