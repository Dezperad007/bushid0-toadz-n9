import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { walletToFid } from "@/lib/wallet-fid"

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { fid, walletAddress, displayName, pfpUrl } = body

    if (!fid && !walletAddress) {
      return NextResponse.json({ error: "FID or wallet address required" }, { status: 400 })
    }

    if (!displayName || !displayName.trim()) {
      return NextResponse.json({ error: "Display name is required" }, { status: 400 })
    }

    // Sanitize inputs
    const cleanName = displayName.trim().slice(0, 50)
    const cleanPfp = pfpUrl?.trim().slice(0, 500) || null
    const normalizedWallet = walletAddress?.toLowerCase()

    // Validate pfpUrl is a real URL if provided
    if (cleanPfp) {
      try {
        new URL(cleanPfp)
      } catch {
        return NextResponse.json({ error: "Invalid profile picture URL" }, { status: 400 })
      }
    }

    const updatePayload = {
      display_name: cleanName,
      pfp_url: cleanPfp,
      custom_display_name: cleanName,
      custom_pfp_url: cleanPfp,
      updated_at: new Date().toISOString(),
    }

    let data = null
    let userExists = false

    console.log("[v0] Update profile request:", { fid, walletAddress: normalizedWallet, displayName: cleanName })

    // First check if user exists by FID
    if (fid && !isNaN(Number(fid))) {
      const { data: existingUser } = await supabase
        .from("user_profiles")
        .select("id, fid, wallet_address")
        .eq("fid", Number(fid))
        .maybeSingle()
      
      if (existingUser) {
        userExists = true
        const { data: updatedUser, error: updateError } = await supabase
          .from("user_profiles")
          .update({
            ...updatePayload,
            // Backfill wallet_address when the FID row is missing it, otherwise
            // /api/get-profile?walletAddress=... (used by the main page) can't
            // find this row and the saved name never shows up there.
            ...(normalizedWallet && !existingUser.wallet_address
              ? { wallet_address: normalizedWallet }
              : {}),
          })
          .eq("fid", Number(fid))
          .select("fid, display_name, pfp_url, custom_display_name, custom_pfp_url, wallet_address")
          .single()
        
        if (!updateError) {
          data = updatedUser
          console.log("[v0] Updated user by FID:", updatedUser)
        } else {
          console.error("[v0] FID update error:", updateError)
        }
      }
    }

    // If FID didn't match, try wallet_address, then fall back to the CANONICAL
    // pseudo-FID for this wallet (handles older points rows where wallet_address
    // was never backfilled so they only match by fid).
    if (!data && normalizedWallet) {
      let existingUser = (
        await supabase
          .from("user_profiles")
          .select("id, fid, wallet_address")
          .ilike("wallet_address", normalizedWallet)
          .maybeSingle()
      ).data

      if (!existingUser) {
        const canonicalFid = walletToFid(normalizedWallet)
        const byCanonical = await supabase
          .from("user_profiles")
          .select("id, fid, wallet_address")
          .eq("fid", canonicalFid)
          .maybeSingle()
        existingUser = byCanonical.data
      }

      if (existingUser) {
        userExists = true
        const { data: updatedUser, error: updateError } = await supabase
          .from("user_profiles")
          .update({
            ...updatePayload,
            // Backfill wallet_address so future lookups by wallet succeed.
            wallet_address: existingUser.wallet_address || normalizedWallet,
          })
          .eq("id", existingUser.id)
          .select("fid, display_name, pfp_url, custom_display_name, custom_pfp_url, wallet_address")
          .single()
        
        if (!updateError) {
          data = updatedUser
          console.log("[v0] Updated user by wallet:", updatedUser)
        } else {
          console.error("[v0] Wallet update error:", updateError)
        }
      }
    }
    
    console.log("[v0] User exists check:", { userExists, hasData: !!data })

    // If no existing user found, auto-create one for wallet users
    if (!data && normalizedWallet) {
      console.log("[v0] No existing user found, creating new profile for wallet:", normalizedWallet)
      
      // CANONICAL pseudo-FID (keccak256 -> mod 1e6 + 2_000_000) so a profile edit
      // lands on the SAME user_profiles row that points/claims/games use for this
      // wallet. (Previously a charCode hash created a separate 1M-11M row that the
      // leaderboard/claim system never saw.)
      const pseudoFid = walletToFid(normalizedWallet)

      const newUserPayload = {
        fid: fid ? Number(fid) : pseudoFid,
        wallet_address: normalizedWallet,
        username: `@${normalizedWallet.slice(0, 8)}`,
        display_name: cleanName,
        pfp_url: cleanPfp,
        custom_display_name: cleanName,
        custom_pfp_url: cleanPfp,
        total_points: 0,
        available_points: 0,
        claimed_tokens: 0,
        streak_days: 0,
        games_played: 0,
        high_score: 0,
        total_score: 0,
        time_played_minutes: 0,
        treasures_found: 0,
        items_collected: 0,
        session_count: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }

      const { data: newUser, error: createError } = await supabase
        .from("user_profiles")
        .insert([newUserPayload])
        .select("fid, display_name, pfp_url, custom_display_name, custom_pfp_url, wallet_address")
        .single()

      if (createError) {
        console.error("[v0] Failed to create user profile:", createError)
        return NextResponse.json({ error: "Failed to create profile: " + createError.message }, { status: 500 })
      }

      console.log("[v0] Created new user profile:", newUser)
      data = newUser

      // Also create/update entry in user_leaderboard
      await supabase
        .from("user_leaderboard")
        .upsert({
          fid: newUserPayload.fid,
          wallet_address: normalizedWallet,
          username: newUserPayload.username,
          display_name: cleanName,
          pfp_url: cleanPfp,
          total_points: 0,
          available_points: 0,
          claimed_tokens: 0,
          streak_days: 0,
          games_played: 0,
          high_score: 0,
          total_score: 0,
          time_played_minutes: 0,
          treasures_found: 0,
          last_active: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'fid' })
    }

    if (!data) {
      console.error("[v0] Profile update failed:", { fid, walletAddress })
      return NextResponse.json({ error: "Failed to update profile" }, { status: 500 })
    }

    // Sync custom profile to user_leaderboard by WALLET ADDRESS (since FIDs may differ)
    // This ensures the leaderboard shows the updated profile
    const walletToSync = data.wallet_address?.toLowerCase() || normalizedWallet
    if (walletToSync) {
      const leaderboardUpdate = {
        display_name: cleanName,
        pfp_url: cleanPfp,
        updated_at: new Date().toISOString(),
      }
      
      // Update by wallet_address (case-insensitive)
      const { error: lbError } = await supabase
        .from("user_leaderboard")
        .update(leaderboardUpdate)
        .ilike("wallet_address", walletToSync)
      
      if (lbError) {
        console.log("[v0] Could not sync to user_leaderboard:", lbError.message)
      } else {
        console.log("[v0] Synced profile to user_leaderboard for wallet:", walletToSync)
      }
      
      // Also update user_points table
      await supabase
        .from("user_points")
        .update({
          display_name: cleanName,
          pfp_url: cleanPfp,
        })
        .ilike("wallet_address", walletToSync)
    }

    return NextResponse.json({
      success: true,
      user: data,
    })
  } catch (error) {
    console.error("Update profile error:", error)
    return NextResponse.json(
      { error: "Failed to update profile" },
      { status: 500 }
    )
  }
}
