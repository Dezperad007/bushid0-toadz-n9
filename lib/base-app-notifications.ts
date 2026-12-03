import { createClient } from "@supabase/supabase-js"
import { deliverNotificationBatches } from "@/lib/notification-url"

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

  // Host allowlist, 5s per-request timeout and per-batch error isolation live in
  // deliverNotificationBatches (lib/notification-url.ts).
  const delivery = await deliverNotificationBatches(rows, {
    notificationId: params.notificationId,
    title: params.title,
    body: params.body,
    targetUrl: params.targetUrl,
  })
  result.attempted = delivery.attempted
  result.successful = delivery.successful
  result.invalid = delivery.invalid
  result.rateLimited = delivery.rateLimited
  result.errors.push(...delivery.errors)
  const invalidTokens = delivery.invalidTokens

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
