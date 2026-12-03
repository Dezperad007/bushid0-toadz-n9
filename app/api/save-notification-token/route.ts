import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getVerifiedIdentity } from "@/lib/verified-identity"
import { isAllowedNotificationUrl, KNOWN_NOTIFICATION_APP_FIDS, notificationUrlHost } from "@/lib/notification-url"
import { serviceRoleKey } from "@/lib/supabase-service-key"

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  serviceRoleKey()
)

// Backup endpoint: saves notification token from addMiniApp() SDK response
// The webhook is the primary path, but this ensures we capture tokens
// even if the webhook verification fails or is delayed
export async function POST(request: NextRequest) {
  try {
    const identity = await getVerifiedIdentity(request)
    if (!identity) return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    const __jb13 = await parseJsonBody(request)
    if (!__jb13.ok) return badJsonResponse()
    const { token, url, appFid } = __jb13.data
    const fid = identity.fid

    if (!token || !url) {
      return NextResponse.json({ error: "Missing token or url" }, { status: 400 })
    }
    if (typeof token !== "string" || token.length > 512) {
      return NextResponse.json({ error: "Invalid token" }, { status: 400 })
    }
    // The url is POSTed to later by the daily cron: only known notification hosts.
    if (!isAllowedNotificationUrl(url)) {
      console.warn("[notifications] rejected notification url host:", notificationUrlHost(url))
      return NextResponse.json({ error: "Unsupported notification url" }, { status: 400 })
    }

    // app_fid distinguishes the host: 9152 = Farcaster/Warpcast, 309857 = Base App.
    // Base App forked off the Farcaster Mini App platform and is NOT relayed by
    // Neynar, so we must store its tokens ourselves to deliver notifications.
    // Defaults to 9152 when the client doesn't specify (legacy Farcaster path).
    const resolvedAppFid = Number(appFid) || 9152
    if (!KNOWN_NOTIFICATION_APP_FIDS.has(resolvedAppFid)) {
      return NextResponse.json({ error: "Unsupported appFid" }, { status: 400 })
    }

    const { error } = await supabase
      .from("notification_tokens")
      .upsert(
        {
          fid: Number(fid),
          token,
          url,
          app_fid: resolvedAppFid,
          enabled: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "fid,app_fid" }
      )

    if (error) {
      console.error("Save notification token error:", error)
      return NextResponse.json({ error: "Failed to save token" }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Save notification token error:", error)
    return NextResponse.json({ error: "Failed" }, { status: 500 })
  }
}
