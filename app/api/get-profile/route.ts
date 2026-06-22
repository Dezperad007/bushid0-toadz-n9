import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { walletToFid } from "@/lib/wallet-fid"

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const fid = searchParams.get("fid")
    const walletAddress = searchParams.get("walletAddress")

    if (!fid && !walletAddress) {
      return NextResponse.json({ error: "FID or wallet address required" }, { status: 400 })
    }

    let profile = null
    const normalizedWallet = walletAddress?.toLowerCase()

    // Try FID first
    if (fid && !isNaN(Number(fid))) {
      const { data } = await supabase
        .from("user_profiles")
        .select("fid, display_name, pfp_url, custom_display_name, custom_pfp_url, wallet_address, username")
        .eq("fid", Number(fid))
        .maybeSingle()
      profile = data
    }

    // If no FID match, try wallet
    if (!profile && normalizedWallet) {
      const { data } = await supabase
        .from("user_profiles")
        .select("fid, display_name, pfp_url, custom_display_name, custom_pfp_url, wallet_address, username")
        .ilike("wallet_address", normalizedWallet)
        .maybeSingle()
      profile = data
    }

    // Final fallback: the CANONICAL pseudo-FID for this wallet. Points/games/claims
    // create the user row under walletToFid(wallet), and a profile edit may have
    // landed there before wallet_address was backfilled. Matching update-profile's
    // logic here guarantees the saved custom profile is always found (no resets).
    if (!profile && normalizedWallet) {
      const canonicalFid = walletToFid(normalizedWallet)
      const { data } = await supabase
        .from("user_profiles")
        .select("fid, display_name, pfp_url, custom_display_name, custom_pfp_url, wallet_address, username")
        .eq("fid", canonicalFid)
        .maybeSingle()
      profile = data
    }

    if (!profile) {
      return NextResponse.json({ 
        success: true, 
        profile: null,
        message: "No saved profile found"
      })
    }

    // Return profile with custom fields taking priority
    return NextResponse.json({
      success: true,
      profile: {
        fid: profile.fid,
        username: profile.username,
        displayName: profile.custom_display_name || profile.display_name,
        pfpUrl: profile.custom_pfp_url || profile.pfp_url,
        walletAddress: profile.wallet_address,
        hasCustomProfile: !!(profile.custom_display_name || profile.custom_pfp_url),
      }
    })
  } catch (error) {
    console.error("Get profile error:", error)
    return NextResponse.json(
      { error: "Failed to get profile" },
      { status: 500 }
    )
  }
}
