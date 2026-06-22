import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const fid = searchParams.get("fid")

  if (fid) {
    const { data } = await supabase
      .from("notification_tokens")
      .select("fid, enabled")
      .eq("fid", parseInt(fid))
      .eq("enabled", true)
      .limit(1)

    const hasToken = data && data.length > 0
    return NextResponse.json({
      fid: parseInt(fid),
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
