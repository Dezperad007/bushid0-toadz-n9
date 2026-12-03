import { getVerifiedFid } from "@/lib/verified-identity"
import { isInternalRequest } from "@/lib/internal-auth"
import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { serviceRoleKey } from "@/lib/supabase-service-key"

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey())

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const fid = searchParams.get("fid")
  const appFid = searchParams.get("appFid")
  const requestedFid = fid === null ? NaN : Number(fid)
  const requestedAppFid = appFid === null ? null : Number(appFid)

  if (fid !== null) {
    // Per-user status: only that Farcaster user (Quick Auth) or an operator.
    const callerFid = await getVerifiedFid(request)
    if (!isInternalRequest(request) && callerFid !== requestedFid) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    if (!Number.isSafeInteger(requestedFid) || requestedFid <= 0 ||
        (requestedAppFid !== null && (!Number.isSafeInteger(requestedAppFid) || requestedAppFid <= 0))) {
      return NextResponse.json({ error: "Invalid FID" }, { status: 400 })
    }
    let query = supabase
      .from("notification_tokens")
      .select("fid, enabled")
      .eq("fid", requestedFid)
      .eq("enabled", true)
    // Do not treat a token for the other mini-app host as proof of an add here.
    if (requestedAppFid !== null) query = query.eq("app_fid", requestedAppFid)
    const { data } = await query.limit(1)

    const hasToken = data && data.length > 0
    return NextResponse.json({
      fid: requestedFid,
      // A stored enabled token is evidence of an add, without exposing its value.
      hasAddedApp: hasToken,
      hasNotificationToken: hasToken,
      canReceiveNotifications: hasToken,
    })
  } else {
    const { count } = await supabase
      .from("notification_tokens")
      .select("*", { count: "exact", head: true })
      .eq("enabled", true)

    return NextResponse.json({
      totalUsersWithNotifications: count || 0,
    })
  }
}
