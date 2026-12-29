import { createHash } from "crypto"
import { publishNeynarNotification } from "@/lib/neynar-notifications"
import { sendBaseAppNotifications } from "@/lib/base-app-notifications"
import { sendDailyWebPush } from "@/lib/web-push-server"
import { buildTelegramCyclePost, sendTelegramCyclePost } from "@/lib/telegram-cycle"
import {
  cycleNotificationCopy,
  cycleReminderArtVariant,
  type CycleNotificationCopy,
  type CycleShareEvent,
  type TournamentCycle,
} from "@/lib/tournament-cycles"
import {
  recordCycleFinalResults,
  releaseCycleNotification,
  releaseCycleTelegram,
  stampCycleNotification,
  stampCycleTelegram,
} from "@/lib/tournament-cycle-store"

export type CycleNotifyChannel = "push" | "telegram"

export function cycleNotificationsMaySendLive(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CYCLE_NOTIFICATIONS_LIVE !== "1") return false
  if (env.NODE_ENV === "test") return false
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "production") return false
  return true
}

export function parseCycleNotifyChannels(value: unknown): CycleNotifyChannel[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : []
  const channels = raw
    .map((item) => String(item).trim().toLowerCase())
    .filter((item): item is CycleNotifyChannel => item === "push" || item === "telegram")
  return channels.length ? [...new Set(channels)] : ["push", "telegram"]
}

export function cyclePushAlreadySent(cycle: TournamentCycle, event: CycleShareEvent): boolean {
  if (event === "countdown") return Boolean(cycle.countdownNotifiedAt)
  if (event === "countdown1") return Boolean(cycle.countdown1NotifiedAt)
  if (event === "gate") return Boolean(cycle.gateNotifiedAt)
  if (event === "start") return Boolean(cycle.startNotifiedAt || cycle.gateNotifiedAt)
  if (event === "reminder") return Boolean(cycle.lastReminderNotifiedAt)
  return Boolean(cycle.endNotifiedAt)
}

export function cycleTelegramAlreadySent(cycle: TournamentCycle, event: CycleShareEvent): boolean {
  if (event === "countdown") return Boolean(cycle.countdownTelegramAt)
  if (event === "countdown1") return Boolean(cycle.countdown1TelegramAt)
  if (event === "gate") return Boolean(cycle.gateTelegramAt)
  if (event === "start") return Boolean(cycle.startTelegramAt)
  if (event === "reminder") return Boolean(cycle.reminderTelegramAt)
  return Boolean(cycle.endTelegramAt)
}

function cycleUuid(seasonYear: number, cycleNumber: number, kind: string, stamp: string): string {
  const h = createHash("sha1").update(`bushido-toadz-cycle:${seasonYear}:${cycleNumber}:${kind}:${stamp}`).digest("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

function channelSucceeded(result: unknown): boolean {
  if (!result || typeof result !== "object") return false
  const row = result as Record<string, unknown>
  if (row.ok === true) return true
  if (typeof row.sent === "number" && row.sent > 0) return true
  if (typeof row.successful === "number" && row.successful > 0) return true
  return false
}

async function sendPushChannels(copy: CycleNotificationCopy, targetUrl: string, uuid: string) {
  const [neynar, baseTokens, webPush] = await Promise.all([
    publishNeynarNotification(process.env.NEYNAR_API_KEY, {
      target_fids: [],
      notification: { title: copy.shortTitle, body: copy.shortBody, target_url: targetUrl, uuid },
    }).catch((err) => ({ ok: false, queued: false, error: err?.message || "Neynar threw" })),
    sendBaseAppNotifications({
      title: copy.shortTitle,
      body: copy.shortBody,
      targetUrl,
      notificationId: uuid,
    }).catch((err) => ({ attempted: 0, successful: 0, invalid: 0, rateLimited: 0, errors: [err?.message || "threw"] })),
    sendDailyWebPush({ title: copy.title, body: copy.body, url: targetUrl, tag: `bt-cycle-${uuid}` }, Date.now() + 45_000).catch((err) => ({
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

export async function dispatchCycleNotification(opts: {
  cycle: TournamentCycle
  event: CycleShareEvent
  now?: number
  channels?: CycleNotifyChannel[]
  dryRun?: boolean
  baseUrl?: string
}): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now()
  const channels = opts.channels?.length ? opts.channels : (["push", "telegram"] as CycleNotifyChannel[])
  const copy = cycleNotificationCopy(opts.event, opts.cycle, now)
  const art = opts.event === "reminder" ? cycleReminderArtVariant(opts.cycle.cycleNumber, { now, startsAt: opts.cycle.startsAt }) : undefined
  const baseUrl = opts.baseUrl || process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
  const targetUrl = `${baseUrl}${copy.targetPath}`
  const telegram = buildTelegramCyclePost({ cycle: opts.cycle, event: opts.event, copy, art })
  const wantPush = channels.includes("push")
  const wantTelegram = channels.includes("telegram")
  const telegramOnly = wantTelegram && !wantPush

  if (opts.dryRun || !cycleNotificationsMaySendLive()) {
    return {
      preview: true,
      live: false,
      sent: false,
      event: opts.event,
      cycleNumber: opts.cycle.cycleNumber,
      title: copy.title,
      body: copy.body,
      shortTitle: copy.shortTitle,
      shortBody: copy.shortBody,
      targetUrl,
      channels,
      telegram,
    }
  }

  if (telegramOnly) {
    if (!cyclePushAlreadySent(opts.cycle, opts.event) && opts.event !== "reminder") {
      return { preview: false, live: true, sent: false, reason: "telegram backfill needs the event to have been sent already", event: opts.event }
    }
    if (cycleTelegramAlreadySent(opts.cycle, opts.event)) {
      return { preview: false, live: true, sent: false, reason: "telegram already sent", event: opts.event, telegram }
    }
    const claimed = await stampCycleTelegram(opts.cycle, opts.event)
    if (!claimed) return { preview: false, live: true, sent: false, reason: "telegram already claimed", event: opts.event }
    const result = await sendTelegramCyclePost(telegram)
    if (!result.ok) await releaseCycleTelegram(opts.cycle, opts.event)
    return { preview: false, live: true, sent: result.ok, event: opts.event, channels, telegram: result }
  }

  if (wantPush && cyclePushAlreadySent(opts.cycle, opts.event) && opts.event !== "reminder") {
    if (wantTelegram && !cycleTelegramAlreadySent(opts.cycle, opts.event)) {
      return dispatchCycleNotification({ ...opts, channels: ["telegram"] })
    }
    return { preview: false, live: true, sent: false, reason: "already sent", event: opts.event }
  }

  const claimed = wantPush ? await stampCycleNotification(opts.cycle, opts.event, new Date(now).toISOString(), now) : true
  if (wantPush && !claimed) {
    return { preview: false, live: true, sent: false, reason: "already claimed", event: opts.event }
  }

  const stampKey = opts.event === "reminder" ? new Date(now).toISOString().slice(0, 10) : opts.event
  const uuid = cycleUuid(opts.cycle.seasonYear, opts.cycle.cycleNumber, opts.event, stampKey)
  const push = wantPush ? await sendPushChannels(copy, targetUrl, uuid) : null
  let telegramResult = null
  if (wantTelegram && !cycleTelegramAlreadySent(opts.cycle, opts.event)) {
    const telegramClaimed = await stampCycleTelegram(opts.cycle, opts.event)
    if (telegramClaimed) {
      telegramResult = await sendTelegramCyclePost(telegram)
      if (!telegramResult.ok) await releaseCycleTelegram(opts.cycle, opts.event)
    } else {
      telegramResult = { ok: false, error: "telegram already claimed" }
    }
  }

  const pushOk = push ? channelSucceeded(push.neynar) || channelSucceeded(push.baseTokens) || channelSucceeded(push.webPush) : false
  const telegramOk = Boolean(telegramResult && channelSucceeded(telegramResult))
  if (wantPush && !pushOk && !telegramOk) await releaseCycleNotification(opts.cycle, opts.event)

  let payouts = null
  if (opts.event === "end") payouts = await recordCycleFinalResults(opts.cycle)

  return {
    preview: false,
    live: true,
    sent: pushOk || telegramOk,
    event: opts.event,
    cycleNumber: opts.cycle.cycleNumber,
    stamped: claimed,
    channels: { push, telegram: telegramResult },
    payouts,
  }
}
