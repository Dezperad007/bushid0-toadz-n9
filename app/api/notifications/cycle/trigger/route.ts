import { createHash } from "crypto"
import { type NextRequest, NextResponse } from "next/server"
import { authorizeCycleTrigger } from "@/lib/notification-auth"
import { publishNeynarNotification } from "@/lib/neynar-notifications"
import { sendBaseAppNotifications } from "@/lib/base-app-notifications"
import { countWebPushAudience, sendDailyWebPush } from "@/lib/web-push-server"
import {
  clipNotificationText,
  cycleNotificationCopy,
  parseCycleOneOffEvent,
  selectCycleOneOffJob,
} from "@/lib/tournament-cycles"
import { loadTournamentCycles, stampCycleNotification } from "@/lib/tournament-cycle-store"

export const dynamic = "force-dynamic"
export const maxDuration = 60

function cycleUuid(seasonYear: number, cycleNumber: number, kind: string, stamp: string): string {
  const h = createHash("sha1").update(`bushido-toadz-cycle:${seasonYear}:${cycleNumber}:${kind}:${stamp}`).digest("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

function cycleNotificationsMaySendLive(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CYCLE_NOTIFICATIONS_LIVE !== "1") return false
  if (env.NODE_ENV === "test") return false
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "production") return false
  return true
}

async function readTriggerInput(request: NextRequest): Promise<{ event: string | null; cycle: number; dryRun: boolean }> {
  const url = new URL(request.url)
  let body: Record<string, unknown> = {}
  if (request.method === "POST") {
    body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  }
  const event = String(body.event ?? url.searchParams.get("event") ?? "") || null
  const cycle = Number(body.cycle ?? url.searchParams.get("cycle") ?? 1) || 1
  const dryRun =
    body.dryRun === true ||
    body.dryRun === "1" ||
    url.searchParams.get("dryRun") === "1" ||
    url.searchParams.get("preview") === "1"
  return { event, cycle, dryRun }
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

async function handle(request: NextRequest) {
  const denied = authorizeCycleTrigger(request)
  if (denied) return denied

  const input = await readTriggerInput(request)
  const event = parseCycleOneOffEvent(input.event)
  if (!event) {
    return NextResponse.json({ error: "event must be countdown, countdown1, or gate" }, { status: 400 })
  }

  const now = Date.now()
  const loaded = await loadTournamentCycles()
  const cycle = loaded.cycles.find((row) => row.cycleNumber === input.cycle) || null
  if (!cycle) return NextResponse.json({ error: "cycle not found" }, { status: 404 })

  const job = selectCycleOneOffJob(cycle, event, now)
  const copy = cycleNotificationCopy(event, cycle, now)
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
  const targetUrl = `${baseUrl}${copy.targetPath}`
  const recipientCount = await countWebPushAudience()
  const dryRun = input.dryRun || !cycleNotificationsMaySendLive()

  if (!job) {
    return NextResponse.json({
      preview: true,
      live: false,
      sent: false,
      reason: event === "countdown" && cycle.countdownNotifiedAt
        ? "countdown already sent"
        : event === "countdown1" && cycle.countdown1NotifiedAt
          ? "countdown1 already sent"
          : event === "gate" && cycle.gateNotifiedAt
            ? "gate already sent"
            : event === "countdown" || event === "countdown1"
              ? `${event} is only available before Cycle 1 Gi starts`
              : "gate opens only at or after Cycle 1 Gi start",
      event,
      cycleNumber: cycle.cycleNumber,
      title: copy.title,
      body: copy.body,
      targetUrl,
      recipientCount,
    })
  }

  if (dryRun) {
    return NextResponse.json({
      preview: true,
      live: false,
      sent: false,
      reason: input.dryRun ? "dry-run" : "dry-run: live cycle notifications are disabled",
      event,
      cycleNumber: cycle.cycleNumber,
      seasonYear: cycle.seasonYear,
      title: copy.title,
      body: copy.body,
      targetUrl,
      recipientCount,
    })
  }

  const uuid = cycleUuid(cycle.seasonYear, cycle.cycleNumber, event, event)
  const channels = await sendCycleBroadcast(copy.title, copy.body, targetUrl, uuid)
  const stamped = await stampCycleNotification(cycle, event)
  return NextResponse.json({
    preview: false,
    live: true,
    sent: true,
    event,
    cycleNumber: cycle.cycleNumber,
    stamped,
    recipientCount,
    channels,
  })
}

export async function GET(request: NextRequest) {
  return handle(request)
}

export async function POST(request: NextRequest) {
  return handle(request)
}
