import "server-only"
import webpush from "web-push"
import { createClient } from "@supabase/supabase-js"
import {
  buildPushPayload,
  isGoneStatus,
  isMissingOriginColumn,
  isPreviewPushOrigin,
  mapWithConcurrency,
  type WebPushPayload,
} from "@/lib/web-push-shared"

export const WEB_PUSH_TABLE = "web_push_subscriptions"

export type WebPushRow = {
  id: number
  endpoint: string
  p256dh: string
  auth: string
  failure_count: number
  origin?: string | null
}

export type WebPushSendResult = {
  configured: boolean
  audience: number
  sent: number
  failed: number
  removed: number
  skipped: number
  error?: string
}

let configured: boolean | null = null

/** Configure VAPID once per instance. False when the env vars are missing. */
export function ensureVapid(): boolean {
  if (configured !== null) return configured
  const pub = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  const subject = process.env.VAPID_SUBJECT || "https://bushidotoadz.world"
  if (!pub || !priv) {
    configured = false
    return false
  }
  try {
    webpush.setVapidDetails(subject, pub, priv)
    configured = true
  } catch (err) {
    console.error("[web-push] invalid VAPID configuration:", (err as Error)?.message)
    configured = false
  }
  return configured
}

export function vapidPublicKey(): string | null {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY || null
}

export function pushDb() {
  return createClient(
    (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  )
}

type SendOutcome = "sent" | "gone" | "failed"

/** Send one payload to one row and update its bookkeeping (delete on 404/410). */
export async function sendToRow(
  db: ReturnType<typeof pushDb>,
  row: WebPushRow,
  payload: string,
  opts: { ttl?: number; topic?: string } = {},
): Promise<SendOutcome> {
  try {
    await webpush.sendNotification(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      payload,
      { TTL: opts.ttl ?? 12 * 60 * 60, urgency: "normal", topic: opts.topic, timeout: 10_000 },
    )
    await db
      .from(WEB_PUSH_TABLE)
      .update({ last_success_at: new Date().toISOString(), failure_count: 0 })
      .eq("id", row.id)
    return "sent"
  } catch (err: any) {
    const status: number | undefined = err?.statusCode
    if (isGoneStatus(status)) {
      await db.from(WEB_PUSH_TABLE).delete().eq("id", row.id)
      return "gone"
    }
    await db
      .from(WEB_PUSH_TABLE)
      .update({ failure_count: (row.failure_count || 0) + 1, updated_at: new Date().toISOString() })
      .eq("id", row.id)
    return "failed"
  }
}

const SELECT_WITH_ORIGIN = "id, endpoint, p256dh, auth, failure_count, origin" as const
const SELECT_WITHOUT_ORIGIN = "id, endpoint, p256dh, auth, failure_count" as const

/** Every subscription, paged (PostgREST caps a single select at 1000 rows). */
async function loadAll(db: ReturnType<typeof pushDb>): Promise<WebPushRow[]> {
  const rows: WebPushRow[] = []
  const PAGE = 1000
  let columns: typeof SELECT_WITH_ORIGIN | typeof SELECT_WITHOUT_ORIGIN = SELECT_WITH_ORIGIN
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from(WEB_PUSH_TABLE)
      .select(columns)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error && columns === SELECT_WITH_ORIGIN && isMissingOriginColumn(error)) {
      columns = SELECT_WITHOUT_ORIGIN
      from -= PAGE
      continue
    }
    if (error) throw new Error(`load subscriptions: ${error.message}`)
    rows.push(...(((data ?? []) as unknown) as WebPushRow[]))
    if (!data || data.length < PAGE) break
  }
  return rows
}

/** Count deliverable subscriptions with the same preview-host filter as a live send. */
export async function countWebPushAudience(): Promise<number> {
  try {
    const rows = await loadAll(pushDb())
    return rows.filter((row) => !isPreviewPushOrigin(row.origin)).length
  } catch (err) {
    console.warn("[web-push] audience count failed:", err instanceof Error ? err.message : err)
    return 0
  }
}

/**
 * The daily broadcast. Bounded concurrency, and no new sends after `deadline`
 * (epoch ms) so the function finishes inside maxDuration.
 */
export async function sendDailyWebPush(p: WebPushPayload, deadline: number, concurrency = 25): Promise<WebPushSendResult> {
  const result: WebPushSendResult = { configured: false, audience: 0, sent: 0, failed: 0, removed: 0, skipped: 0 }
  if (!ensureVapid()) return { ...result, error: "VAPID keys not set" }
  result.configured = true
  const db = pushDb()
  const loaded = await loadAll(db)
  // Legacy rows have origin=null and still send. Skip any future row tagged with a preview host.
  const rows = loaded.filter((row) => !isPreviewPushOrigin(row.origin))
  result.audience = rows.length
  if (!rows.length) return result
  const payload = buildPushPayload(p)
  const { results, skipped } = await mapWithConcurrency(rows, concurrency, deadline, (row) =>
    sendToRow(db, row, payload, { topic: "daily" }),
  )
  for (const r of results) {
    if (r === "sent") result.sent++
    else if (r === "gone") result.removed++
    else result.failed++
  }
  result.skipped = skipped
  if (skipped) result.error = `deadline reached; ${skipped} not attempted`
  return result
}
