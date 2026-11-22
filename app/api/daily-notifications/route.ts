import { type NextRequest, NextResponse } from "next/server"
import { createHash } from "crypto"
import { createClient } from "@supabase/supabase-js"
import { sendBaseAppNotifications, sendBaseDashboardNotifications } from "@/lib/base-app-notifications"
import { authorizeNotificationSender, isVercelCronRequest } from "@/lib/notification-auth"
import { pickDailyMessage, pickDailyRiddle, riddleImageUrl, utcDayNumber, DAILY_MESSAGES } from "@/lib/toby-lore"
import { buildTelegramDailyPost, sendTelegramDailyPost, DEFAULT_TELEGRAM_CHAT_ID } from "@/lib/telegram-daily"
import { appendRun, getRecentRuns, hasRunToday, utcDayKey, type NotificationRun } from "@/lib/notification-run-log"
import { easternHour, isEasternSendHour, SEND_HOUR_ET } from "@/lib/notification-schedule"
import { sendDailyWebPush } from "@/lib/web-push-server"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const NEYNAR_API_KEY = process.env.NEYNAR_API_KEY

// Where a tap on the notification lands. `m` carries the message index so the
// share modal can offer the matching riddle instead of a random one.
function notificationTargetPath(messageIndex: number, dayNumber: number): string {
  // `d` (UTC day number) pins the riddle to the day the notification was sent,
  // independent of the message index, so the riddle rotates even on manual ?m= sends.
  return `/?notif=daily&share=1&m=${messageIndex}&d=${dayNumber}`
}

// Clip by code points so an emoji is never cut in half.
function clip(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : chars.slice(0, max - 1).join("") + "…"
}

// Farcaster / Warpcast users via Neynar. An empty target_fids array is Neynar's
// documented "broadcast to every subscriber of this app" -- it only reaches
// people who added the mini app and enabled notifications.
async function sendViaNeynar(title: string, body: string, targetUrl: string, notificationUuid: string) {
  if (!NEYNAR_API_KEY) return { ok: false, error: "NEYNAR_API_KEY not set" }

  const response = await fetch("https://api.neynar.com/v2/farcaster/frame/notifications", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": NEYNAR_API_KEY },
    body: JSON.stringify({
      target_fids: [],
      notification: {
        title: clip(title, 32),
        body: clip(body, 128),
        target_url: targetUrl,
        uuid: notificationUuid,
      },
    }),
  })

  const text = await response.text()
  if (!response.ok) {
    console.error("[notifications] Neynar error:", response.status, text.slice(0, 300))
    return { ok: false, error: `Neynar ${response.status}: ${text.slice(0, 200)}` }
  }

  let json: any = {}
  try {
    json = JSON.parse(text)
  } catch {
    // 202 async campaigns can return a non-JSON body; treat as accepted.
  }
  const delivery = json?.notification_deliveries
  const delivered = Array.isArray(delivery)
    ? delivery.filter((d: any) => d.status === "success").length
    : Number(json?.success_count ?? 0)
  const failed = Array.isArray(delivery)
    ? delivery.filter((d: any) => d.status !== "success").length
    : Number(json?.failure_count ?? 0)
  return { ok: true, delivered, failed, raw: json }
}

// Best-effort stats for the response body only. Never blocks sending.
async function fetchAudienceStats() {
  try {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const [{ count: farcasterUsers }, { count: baseTokens }] = await Promise.all([
      supabase.from("user_profiles").select("*", { count: "exact", head: true }).gt("fid", 0).lt("fid", 2_000_000),
      supabase.from("notification_tokens").select("*", { count: "exact", head: true }).eq("enabled", true),
    ])
    return { farcasterUsers: farcasterUsers ?? 0, baseTokens: baseTokens ?? 0 }
  } catch (err) {
    console.error("[notifications] audience stats failed (non-fatal):", err)
    return { farcasterUsers: null, baseTokens: null }
  }
}

// Deterministic per-day UUID so a retried cron cannot double-deliver on Neynar.
function dailyUuid(dayKey: string, messageIndex: number): string {
  const h = createHash("sha1").update(`bushido-toadz-daily:${dayKey}:${messageIndex}`).digest("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

// Stop starting new web push sends this long after the request began (maxDuration is 60s).
const WEB_PUSH_BUDGET_MS = 45_000

export async function GET(request: NextRequest) {
  const startedAt = Date.now()
  const denied = authorizeNotificationSender(request)
  if (denied) return denied

  const url = new URL(request.url)

  // Read-only: recent run summaries (same CRON_SECRET gate as sending). Never sends anything.
  if (url.searchParams.get("runs") === "1") {
    return NextResponse.json({ runs: await getRecentRuns(14) })
  }

  const isCron = isVercelCronRequest(request)
  const force = url.searchParams.get("force") === "1"
  const previewOnly = url.searchParams.get("preview") === "1"
  const now = new Date()
  const dayKey = utcDayKey(now)

  // Optional override for manual sends: ?m=<index> picks a specific message.
  // Bug fix: Number(null) === 0, so without ?m= every day used to send message 0.
  const mParam = url.searchParams.get("m")
  const requestedIndex = mParam === null || mParam === "" ? Number.NaN : Number(mParam)
  const daily = pickDailyMessage(now)
  const messageIndex =
    Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < DAILY_MESSAGES.length
      ? requestedIndex
      : daily.index
  const message = DAILY_MESSAGES[messageIndex]

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
  const dayNumber = utcDayNumber(now)
  const targetPath = notificationTargetPath(messageIndex, dayNumber)
  const targetUrl = `${baseUrl}${targetPath}`

  // Cron fires at 13:00 and 14:00 UTC; only the one at 9 AM New York time sends.
  // Manual sends (no cron header) are not time-gated.
  if (isCron && !force && !previewOnly && !isEasternSendHour(now)) {
    return NextResponse.json({
      success: true,
      skipped: true,
      reason: `Not ${SEND_HOUR_ET} AM in New York (local hour ${easternHour(now)}); the other daily cron run sends.`,
      dayKey,
    })
  }

  const dailyRiddle = pickDailyRiddle(dayNumber).riddle
  const telegramPost = buildTelegramDailyPost({
    chatId: process.env.TELEGRAM_CHAT_ID || DEFAULT_TELEGRAM_CHAT_ID,
    message,
    riddle: dailyRiddle,
    imageUrl: riddleImageUrl(dailyRiddle, baseUrl),
    targetUrl,
  })

  if (previewOnly) {
    return NextResponse.json({ preview: true, dayKey, messageIndex, message, riddleId: dailyRiddle.id, targetUrl, telegram: telegramPost })
  }

  // Guard against the same-day double send (cron retry, or cron + manual).
  if (!force && (await hasRunToday(dayKey))) {
    return NextResponse.json({
      success: true,
      skipped: true,
      reason: `Already sent for ${dayKey}. Add ?force=1 to send again.`,
      dayKey,
    })
  }


  const run: NotificationRun = {
    dayKey,
    ranAt: now.toISOString(),
    trigger: isCron ? "cron" : "manual",
    messageIndex,
    title: message.title,
    neynar: { ok: false },
    baseTokens: { attempted: 0, successful: 0 },
    baseDashboard: { audience: 0, sent: 0, failed: 0 },
  }

  // Every channel is isolated: one failing never stops the others.
  const [neynar, baseTokens, baseDashboard, stats] = await Promise.all([
    sendViaNeynar(message.title, message.body, targetUrl, dailyUuid(dayKey, messageIndex)).catch((err) => ({
      ok: false,
      error: err?.message || "Neynar request threw",
    })),
    sendBaseAppNotifications({
      title: message.title,
      body: message.body,
      targetUrl,
      notificationId: `daily-${dayKey}-${messageIndex}`,
    }).catch((err) => ({ attempted: 0, successful: 0, invalid: 0, rateLimited: 0, errors: [err?.message || "threw"] })),
    sendBaseDashboardNotifications({ title: message.title, message: message.body, targetPath }).catch((err) => ({
      configured: false,
      audience: 0,
      attempted: 0,
      sent: 0,
      failed: 0,
      errors: [err?.message || "threw"],
    })),
    fetchAudienceStats(),
  ])

  run.neynar = { ok: neynar.ok, delivered: (neynar as any).delivered, failed: (neynar as any).failed, error: (neynar as any).error }
  run.baseTokens = { attempted: baseTokens.attempted, successful: baseTokens.successful, error: baseTokens.errors[0] }
  run.baseDashboard = {
    audience: baseDashboard.audience,
    sent: baseDashboard.sent,
    failed: baseDashboard.failed,
    error: baseDashboard.errors[0],
  }

  // Standard Web Push (installed PWA / normal browsers): after the Neynar send,
  // the same title, body and tap target that Farcaster users got today.
  const webPush = await sendDailyWebPush(
    { title: message.title, body: message.body, url: targetUrl, tag: `bt-daily-${dayKey}` },
    startedAt + WEB_PUSH_BUDGET_MS,
  ).catch((err) => ({
    configured: false,
    audience: 0,
    sent: 0,
    failed: 0,
    removed: 0,
    skipped: 0,
    error: err?.message || "web push threw",
  }))
  run.webPush = {
    audience: webPush.audience,
    sent: webPush.sent,
    failed: webPush.failed,
    removed: webPush.removed,
    skipped: webPush.skipped,
    error: webPush.error,
  }

  // Community Telegram group: after the Neynar and web push sends. At most one post per UTC day,
  // even on ?force=1 re-runs (add &telegram=1 to post again). Failures are logged, never fatal.
  const telegramForce = url.searchParams.get("telegram") === "1"
  const alreadyPosted = !telegramForce && (await getRecentRuns(3).catch(() => [] as NotificationRun[])).some(
    (r) => r.dayKey === dayKey && r.telegram?.ok,
  )
  run.telegram = alreadyPosted
    ? { ok: true, skipped: `already posted for ${dayKey}` }
    : await sendTelegramDailyPost(telegramPost, process.env.TELEGRAM_BOT_TOKEN).catch(() => ({ ok: false, error: "telegram threw" }))
  console.log(
    `[notifications] ${dayKey} ${run.trigger} telegram ok=${run.telegram.ok}${run.telegram.messageId ? ` message_id=${run.telegram.messageId}` : ""}${run.telegram.skipped ? ` skipped=${run.telegram.skipped}` : ""}${run.telegram.error ? ` error=${run.telegram.error}` : ""}`,
  )

  await appendRun(run)

  // One summary line per channel so "did the 9 AM run work?" is answerable from runtime logs.
  console.log(
    `[notifications] ${dayKey} ${run.trigger} farcaster(neynar) ok=${run.neynar.ok} delivered=${run.neynar.delivered ?? 0} failed=${run.neynar.failed ?? 0}${run.neynar.error ? ` error=${run.neynar.error}` : ""}`,
  )
  console.log(
    `[notifications] ${dayKey} ${run.trigger} baseAppTokens attempted=${run.baseTokens.attempted} successful=${run.baseTokens.successful}${run.baseTokens.error ? ` error=${run.baseTokens.error}` : ""}`,
  )
  console.log(
    `[notifications] ${dayKey} ${run.trigger} baseDashboard audience=${run.baseDashboard.audience} sent=${run.baseDashboard.sent} failed=${run.baseDashboard.failed}${run.baseDashboard.error ? ` error=${run.baseDashboard.error}` : ""}`,
  )

  console.log(
    `[notifications] ${dayKey} ${run.trigger} webPush audience=${webPush.audience} sent=${webPush.sent} failed=${webPush.failed} removed=${webPush.removed}${webPush.error ? ` error=${webPush.error}` : ""}`,
  )

  const success =
    neynar.ok || baseTokens.successful > 0 || baseDashboard.sent > 0 || webPush.sent > 0 || (run.telegram.ok && !run.telegram.skipped)

  return NextResponse.json(
    {
      success,
      dayKey,
      trigger: run.trigger,
      message: { index: messageIndex, ...message },
      targetUrl,
      channels: {
        neynar: run.neynar,
        baseAppTokens: run.baseTokens,
        baseDashboard: run.baseDashboard,
        webPush: run.webPush,
        telegram: run.telegram,
      },
      audience: stats,
    },
    { status: success ? 200 : 502 },
  )
}

// Manual trigger with the same logic (Authorization: Bearer <CRON_SECRET>).
export async function POST(request: NextRequest) {
  return GET(request)
}
