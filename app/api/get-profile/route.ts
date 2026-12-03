import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getVerifiedIdentity } from "@/lib/verified-identity"
import { pickWalletFidRow, walletFidCandidates } from "@/lib/wallet-fid"
import { escapeIlikeExact, isEthAddressInput } from "@/lib/address-input"
import { limitRoute } from "@/lib/route-rate-limit"
import { serviceRoleKey } from "@/lib/supabase-service-key"

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  serviceRoleKey()
)

const PROFILE_COLS = "fid, display_name, pfp_url, custom_display_name, custom_pfp_url, wallet_address, username"

function toPublicSafe(profile: {
  fid: number
  username: string | null
  display_name: string | null
  custom_display_name: string | null
  pfp_url: string | null
  custom_pfp_url: string | null
}) {
  return {
    fid: profile.fid,
    username: profile.username,
    displayName: profile.custom_display_name || profile.display_name,
    pfpUrl: profile.custom_pfp_url || profile.pfp_url,
  }
}

function toSelfProfile(profile: {
  fid: number
  username: string | null
  display_name: string | null
  custom_display_name: string | null
  pfp_url: string | null
  custom_pfp_url: string | null
  wallet_address: string | null
}) {
  return {
    ...toPublicSafe(profile),
    walletAddress: profile.wallet_address,
    hasCustomProfile: !!(profile.custom_display_name || profile.custom_pfp_url),
  }
}

/**
 * Authenticated callers receive their own full profile (including wallet).
 * Unauthenticated callers are rejected — public names/ranks live on /api/leaderboard.
 */
export async function GET(request: NextRequest) {
  try {
    const limited = await limitRoute(request, "get-profile")
    if (limited) return limited

    const identity = await getVerifiedIdentity(request)
    if (!identity) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    let profile = null

    const { data: byFid } = await supabase
      .from("user_profiles")
      .select(PROFILE_COLS)
      .eq("fid", identity.fid)
      .maybeSingle()
    profile = byFid

    if (!profile && identity.kind === "wallet" && isEthAddressInput(identity.wallet)) {
      const wallet = identity.wallet.toLowerCase()
      const { data: byWallet } = await supabase
        .from("user_profiles")
        .select(PROFILE_COLS)
        .ilike("wallet_address", escapeIlikeExact(wallet))
        .maybeSingle()
      profile = byWallet

      if (!profile) {
        const candidates = walletFidCandidates(wallet)
        const { data: byCanon } = await supabase
          .from("user_profiles")
          .select(PROFILE_COLS)
          .in("fid", candidates)
        const rows = byCanon ?? []
        profile = pickWalletFidRow(wallet, rows)
      }
    }

    if (!profile) {
      return NextResponse.json({
        success: true,
        profile: null,
        message: "No saved profile found",
      })
    }

    return NextResponse.json({
      success: true,
      profile: toSelfProfile(profile),
    })
  } catch (error) {
    console.error("Get profile error:", error)
    return NextResponse.json({ error: "Failed to get profile" }, { status: 500 })
  }
}
