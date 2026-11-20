import { type NextRequest, NextResponse } from "next/server"
import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { parsePushSubscription, platformFromUserAgent } from "@/lib/web-push-shared"
import { pushDb, WEB_PUSH_TABLE } from "@/lib/web-push-server"
import { getVerifiedIdentity } from "@/lib/verified-identity"
import { clientIp, rateLimit, sharedRateLimit } from "@/lib/rate-limit"

export const dynamic = "force-dynamic"

/**
 * Save (upsert) a browser Web Push subscription for the daily notification.
 * Anonymous is fine: holding the subscription is what matters. If the caller
 * also has a verified Farcaster/wallet session we record the fid/wallet.
 * Per-IP limits are applied in middleware; this adds a tighter hourly cap.
 */
export async function POST(request: NextRequest) {
  const key = `web-push-subscribe|${clientIp(request.headers)}`
  let r = rateLimit(key, 20, 60 * 60_000)
  if (r.ok) r = (await sharedRateLimit(key, 20, 60 * 60_000)) ?? r
  if (!r.ok) return NextResponse.json({ error: "Too many requests" }, { status: 429 })

  const body = await parseJsonBody(request)
  if (!body.ok) return badJsonResponse()
  const parsed = parsePushSubscription(body.data?.subscription)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const ua = (request.headers.get("user-agent") || "").slice(0, 300)
  let fid: number | null = null
  let wallet: string | null = null
  try {
    const identity = await getVerifiedIdentity(request)
    if (identity) {
      fid = identity.fid
      if (identity.kind === "wallet") wallet = identity.wallet.toLowerCase()
    }
  } catch {
    // Identity is optional for push.
  }

  const row: Record<string, unknown> = {
    endpoint: parsed.value.endpoint,
    p256dh: parsed.value.p256dh,
    auth: parsed.value.auth,
    platform: platformFromUserAgent(ua),
    user_agent: ua || null,
    updated_at: new Date().toISOString(),
    failure_count: 0,
  }
  // Never wipe a known identity with null on a later anonymous re-subscribe.
  if (fid) row.fid = fid
  if (wallet) row.wallet = wallet

  const { error } = await pushDb().from(WEB_PUSH_TABLE).upsert(row, { onConflict: "endpoint" })
  if (error) {
    console.error("[web-push] subscribe failed:", error.message)
    return NextResponse.json({ error: "Could not save subscription" }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}
