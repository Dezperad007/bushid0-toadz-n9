import { type NextRequest, NextResponse } from "next/server"
import { authorizeCycleTrigger } from "@/lib/notification-auth"
import { countWebPushAudience } from "@/lib/web-push-server"
import {
  cycleNotificationsMaySendLive,
  cyclePushAlreadySent,
  dispatchCycleNotification,
  parseCycleNotifyChannels,
} from "@/lib/cycle-notify"
import {
  cycleNotificationCopy,
  parseCycleShareEvent,
  selectCycleNotificationJob,
  selectCycleOneOffJob,
  type CycleShareEvent,
} from "@/lib/tournament-cycles"
import { loadTournamentCycles } from "@/lib/tournament-cycle-store"

export const dynamic = "force-dynamic"
export const maxDuration = 60

async function readTriggerInput(request: NextRequest): Promise<{
  event: string | null
  cycle: number
  dryRun: boolean
  channels: unknown
}> {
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
  return { event, cycle, dryRun, channels: body.channels ?? url.searchParams.get("channels") }
}

function eventIsDue(cycle: Parameters<typeof selectCycleOneOffJob>[0], event: CycleShareEvent, now: number): boolean {
  if (event === "countdown" || event === "countdown1" || event === "gate") {
    return selectCycleOneOffJob(cycle, event, now) === event
  }
  return selectCycleNotificationJob(cycle, now) === event
}

async function handle(request: NextRequest) {
  const denied = authorizeCycleTrigger(request)
  if (denied) return denied

  const input = await readTriggerInput(request)
  const rawEvent = input.event
  const event = rawEvent && ["start", "end", "reminder", "countdown", "countdown1", "gate"].includes(rawEvent)
    ? (rawEvent as CycleShareEvent)
    : parseCycleShareEvent(rawEvent) === "start" && rawEvent !== "start"
      ? null
      : rawEvent
        ? parseCycleShareEvent(rawEvent)
        : null
  if (!event || !rawEvent) {
    return NextResponse.json({ error: "event must be start, countdown, countdown1, gate, reminder, or end" }, { status: 400 })
  }

  const now = Date.now()
  const loaded = await loadTournamentCycles()
  const cycle = loaded.cycles.find((row) => row.cycleNumber === input.cycle) || null
  if (!cycle) return NextResponse.json({ error: "cycle not found" }, { status: 404 })

  const channels = parseCycleNotifyChannels(input.channels)
  const telegramOnly = channels.length === 1 && channels[0] === "telegram"
  const copy = cycleNotificationCopy(event, cycle, now)
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
  const targetUrl = `${baseUrl}${copy.targetPath}`
  const recipientCount = await countWebPushAudience()
  const dryRun = input.dryRun || !cycleNotificationsMaySendLive()
  const due = telegramOnly ? cyclePushAlreadySent(cycle, event) || event === "reminder" : eventIsDue(cycle, event, now)

  if (!due && !dryRun) {
    return NextResponse.json({
      preview: true,
      live: false,
      sent: false,
      reason: telegramOnly ? "telegram backfill needs the event to have been sent already" : `${event} is not due`,
      event,
      cycleNumber: cycle.cycleNumber,
      title: copy.title,
      body: copy.body,
      shortTitle: copy.shortTitle,
      shortBody: copy.shortBody,
      targetUrl,
      recipientCount,
      channels,
    })
  }

  const result = await dispatchCycleNotification({
    cycle,
    event,
    now,
    channels,
    dryRun,
    baseUrl,
  })

  return NextResponse.json({
    ...result,
    event,
    cycleNumber: cycle.cycleNumber,
    recipientCount,
    title: copy.title,
    body: copy.body,
    shortTitle: copy.shortTitle,
    shortBody: copy.shortBody,
    targetUrl,
  })
}

export async function GET(request: NextRequest) {
  return handle(request)
}

export async function POST(request: NextRequest) {
  return handle(request)
}
