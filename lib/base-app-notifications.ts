import { createClient } from "@supabase/supabase-js"

// Base App client fid. Base App forked off the Farcaster Mini App platform and
// no longer relays notifications through Neynar -- instead it follows the
// standard Mini App notification protocol where each saved token carries its own
// `url`, and you deliver by POSTing directly to that url.
export const BASE_APP_FID = 309857
export const FARCASTER_APP_FID = 9152

interface NotificationTokenRow {
  fid: number
  token: string
  url: string
  app_fid: number | null
  enabled: boolean
}

interface SendResult {
  attempted: number
  successful: number
  invalid: number
  rateLimited: number
  errors: string[]
}

// Standard Mini App notification POST. The host's notification server accepts a
// batch of up to 100 tokens that all share the same `url`. It responds with
// arrays of successful / invalid / rate-limited tokens so we can prune dead ones.
async function postNotificationBatch(
  url: string,
  tokens: string[],
  payload: { notificationId: string; title: string; body: string; targetUrl: string },
): Promise<{ successful: string[]; invalid: string[]; rateLimited: string[] }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      notificationId: payload.notificationId,
      title: payload.title.slice(0, 32),
      body: payload.body.slice(0, 128),
      targetUrl: payload.targetUrl,
      tokens,
    }),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new Error(`Notification server ${res.status}: ${text.slice(0, 200)}`)
  }

  const json = await res.json().catch(() => ({}))
  const result = json?.result || json || {}
  return {
    successful: result.successfulTokens || [],
    invalid: result.invalidTokens || [],
    rateLimited: result.rateLimitedTokens || [],
  }
}

// Sends a notification to every stored Base App subscriber by grouping their
// tokens per notification-server url and posting in batches of 100.
export async function sendBaseAppNotifications(params: {
  title: string
  body: string
  targetUrl: string
  notificationId: string
}): Promise<SendResult> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const result: SendResult = { attempted: 0, successful: 0, invalid: 0, rateLimited: 0, errors: [] }

  const { data, error } = await supabase
    .from("notification_tokens")
    .select("fid, token, url, app_fid, enabled")
    .eq("app_fid", BASE_APP_FID)
    .eq("enabled", true)

  if (error) {
    result.errors.push(`DB query failed: ${error.message}`)
    return result
  }

  const rows = (data || []) as NotificationTokenRow[]
  if (rows.length === 0) return result

  // Group tokens by their notification-server url.
  const byUrl = new Map<string, string[]>()
  for (const row of rows) {
    if (!row.url || !row.token) continue
    const list = byUrl.get(row.url) || []
    list.push(row.token)
    byUrl.set(row.url, list)
  }

  const invalidTokens: string[] = []

  for (const [url, allTokens] of byUrl) {
    for (let i = 0; i < allTokens.length; i += 100) {
      const batch = allTokens.slice(i, i + 100)
      result.attempted += batch.length
      try {
        const r = await postNotificationBatch(url, batch, {
          notificationId: params.notificationId,
          title: params.title,
          body: params.body,
          targetUrl: params.targetUrl,
        })
        result.successful += r.successful.length
        result.invalid += r.invalid.length
        result.rateLimited += r.rateLimited.length
        invalidTokens.push(...r.invalid)
      } catch (err: any) {
        result.errors.push(err?.message || "unknown send error")
      }
    }
  }

  // Prune tokens the host reported as invalid so we stop trying them.
  if (invalidTokens.length > 0) {
    await supabase
      .from("notification_tokens")
      .update({ enabled: false })
      .eq("app_fid", BASE_APP_FID)
      .in("token", invalidTokens)
  }

  return result
}

// The Base Dashboard Notifications REST API (dashboard.base.org/api/v1/notifications)
// was retired upstream (404 "notification endpoint has been retired") and its
// sender was removed in Dec 2026. Base App users are reached through the token
// protocol above (tokens saved from addMiniApp with app_fid 309857).
