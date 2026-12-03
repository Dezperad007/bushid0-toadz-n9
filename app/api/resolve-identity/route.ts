import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getVerifiedIdentity } from "@/lib/verified-identity"
import { limitRoute } from "@/lib/route-rate-limit"
import { serviceRoleKey } from "@/lib/supabase-service-key"

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  serviceRoleKey()
)

/**
 * Returns the authenticated caller's own identity row.
 * Query fid/wallet are ignored — this is not a public lookup oracle.
 */
export async function GET(request: NextRequest) {
  try {
    const limited = await limitRoute(request, "resolve-identity")
    if (limited) return limited

    const identity = await getVerifiedIdentity(request)
    if (!identity) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    let query = supabase
      .from("user_profiles")
      .select("fid, wallet_address, display_name, custom_display_name")
      .eq("fid", identity.fid)

    const { data } = await query.maybeSingle()

    if (!data) {
      return NextResponse.json({
        fid: identity.fid,
        walletAddress: identity.kind === "wallet" ? identity.wallet : null,
        displayName: null,
      })
    }

    return NextResponse.json({
      fid: data.fid,
      walletAddress: data.wallet_address,
      displayName: data.custom_display_name || data.display_name,
    })
  } catch (error) {
    console.error("Resolve identity error:", error)
    return NextResponse.json({ error: "Failed to resolve identity" }, { status: 500 })
  }
}
