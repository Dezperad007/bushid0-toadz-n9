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

// ---------------------------------------------------------------------------
// Base Dashboard Notifications REST API (official Base App channel)
//
// This is the supported way to reach Base App users who pinned the app and
// enabled notifications. Unlike the token protocol above, Base manages opt-in
// state server-side: we fetch the opted-in wallet addresses by app_url, then
// POST messages to /send. No local token storage required.
//
// Requires:
//   - BASE_NOTIFICATIONS_API_KEY  (Base Dashboard > Settings > API Key)
//   - BASE_APP_URL or NEXT_PUBLIC_BASE_URL  (app URL registered on the Dashboard)
// Shared rate limit: 20 requests/minute per IP across all endpoints.
// ---------------------------------------------------------------------------

const BASE_DASHBOARD_BASE = "https://dashboard.base.org/api/v1/notifications"

export interface DashboardSendResult {
  configured: boolean
  audience: number
  attempted: number
  sent: number
  failed: number
  errors: string[]
}

function getBaseAppUrl(): string | undefined {
  return process.env.BASE_APP_URL || process.env.NEXT_PUBLIC_BASE_URL
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Fetch every wallet address that has notifications enabled for this app,
// following pagination. Returns a de-duplicated, lowercased list.
export async function fetchBaseAppOptedInUsers(): Promise<string[]> {
  const apiKey = process.env.BASE_NOTIFICATIONS_API_KEY
  const appUrl = getBaseAppUrl()
  if (!apiKey || !appUrl) return []

  const addresses = new Set<string>()
  let cursor: string | undefined
  // Safety cap on pages to avoid runaway loops (500/page * 40 = 20k users).
  for (let page = 0; page < 40; page++) {
    const params = new URLSearchParams({
      app_url: appUrl,
      notification_enabled: "true",
      limit: "500",
    })
    if (cursor) params.set("cursor", cursor)

    const res = await fetch(`${BASE_DASHBOARD_BASE}/app/users?${params.toString()}`, {
      headers: { "x-api-key": apiKey },
    })

    if (res.status === 429) {
      // Rate limited -- wait and retry this page.
      await sleep(3500)
      page--
      continue
    }
    if (!res.ok) {
      console.error(`[v0] Base Dashboard users fetch ${res.status}:`, (await res.text()).slice(0, 200))
      break
    }

    const json = await res.json().catch(() => ({}))
    for (const u of json?.users || []) {
      if (u?.address) addresses.add(String(u.address).toLowerCase())
    }
    cursor = json?.nextCursor
    if (!cursor) break
    // Stay under the 20 req/min limit between paginated calls.
    await sleep(3200)
  }

  return Array.from(addresses)
}

// Sends a Base App notification to all opted-in users via the Dashboard API.
// title <= 30 chars, message <= 200 chars, target_path must start with "/".
export async function sendBaseDashboardNotifications(params: {
  title: string
  message: string
  targetPath?: string
}): Promise<DashboardSendResult> {
  const result: DashboardSendResult = {
    configured: false,
    audience: 0,
    attempted: 0,
    sent: 0,
    failed: 0,
    errors: [],
  }

  const apiKey = process.env.BASE_NOTIFICATIONS_API_KEY
  const appUrl = getBaseAppUrl()
  if (!apiKey || !appUrl) {
    result.errors.push("BASE_NOTIFICATIONS_API_KEY or app URL not configured")
    return result
  }
  result.configured = true

  let targetPath = params.targetPath
  if (targetPath && !targetPath.startsWith("/")) targetPath = `/${targetPath}`

  const audience = await fetchBaseAppOptedInUsers()
  result.audience = audience.length
  if (audience.length === 0) return result

  // Send in batches of up to 1,000 addresses (API max), spacing requests to stay
  // within the 20 req/min shared rate limit.
  for (let i = 0; i < audience.length; i += 1000) {
    const batch = audience.slice(i, i + 1000)
    result.attempted += batch.length

    const body: Record<string, unknown> = {
      app_url: appUrl,
      wallet_addresses: batch,
      title: params.title.slice(0, 30),
      message: params.message.slice(0, 200),
    }
    if (targetPath) body.target_path = targetPath.slice(0, 500)

    try {
      const res = await fetch(`${BASE_DASHBOARD_BASE}/send`, {
        method: "POST",
        headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })

      if (res.status === 429 || res.status === 503) {
        // Rate limited / temporarily unavailable -- back off and retry this batch.
        await sleep(4000)
        i -= 1000
        result.attempted -= batch.length
        continue
      }

      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        result.errors.push(`send ${res.status}: ${JSON.stringify(json).slice(0, 150)}`)
        result.failed += batch.length
        continue
      }

      result.sent += Number(json?.sentCount ?? 0)
      result.failed += Number(json?.failedCount ?? 0)
    } catch (err: any) {
      result.errors.push(err?.message || "unknown send error")
      result.failed += batch.length
    }

    // Space out batches to respect the rate limit.
    if (i + 1000 < audience.length) await sleep(3200)
  }

  return result
}
