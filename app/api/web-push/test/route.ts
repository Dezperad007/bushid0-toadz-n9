import { type NextRequest, NextResponse } from "next/server"
import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { buildPushPayload, parsePushSubscription } from "@/lib/web-push-shared"
import { ensureVapid, pushDb, sendToRow, WEB_PUSH_TABLE, type WebPushRow } from "@/lib/web-push-server"
import { rateLimit, sharedRateLimit } from "@/lib/rate-limit"

export const dynamic = "force-dynamic"

/**
 * Send ONE test notification to the caller's own subscription.
 * The caller must present the full subscription (endpoint + keys) and it must
 * already be saved with the same auth secret, so this can never reach anyone
 * else. Capped at 3 per subscription per 10 minutes (plus the middleware IP limit).
 */
export async function POST(request: NextRequest) {
  const body = await parseJsonBody(request)
  if (!body.ok) return badJsonResponse()
  const parsed = parsePushSubscription(body.data?.subscription)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const key = `web-push-test|${parsed.value.endpoint.slice(-64)}`
  let r = rateLimit(key, 3, 10 * 60_000)
  if (r.ok) r = (await sharedRateLimit(key, 3, 10 * 60_000)) ?? r
  if (!r.ok) return NextResponse.json({ error: "Too many test notifications" }, { status: 429 })

  if (!ensureVapid()) return NextResponse.json({ error: "Push is not configured" }, { status: 503 })

  const db = pushDb()
  const { data, error } = await db
    .from(WEB_PUSH_TABLE)
    .select("id, endpoint, p256dh, auth, failure_count")
    .eq("endpoint", parsed.value.endpoint)
    .eq("auth", parsed.value.auth)
    .maybeSingle()
  if (error) return NextResponse.json({ error: "Lookup failed" }, { status: 500 })
  if (!data) return NextResponse.json({ error: "Subscription not found" }, { status: 404 })

  const base = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
  const payload = buildPushPayload({
    title: "Notifications are on",
    body: "Your daily toad lore will land here each morning at 9 AM ET. Stay bushidØ.",
    url: `${base}/?notif=test`,
    tag: "bt-test",
  })
  const outcome = await sendToRow(db, data as WebPushRow, payload, { ttl: 600 })
  return NextResponse.json({ success: outcome === "sent", outcome }, { status: outcome === "sent" ? 200 : 502 })
}
