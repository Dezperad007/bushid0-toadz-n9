import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { pickWalletFidRow, walletFidCandidates } from "@/lib/wallet-fid"
import { resolveWalletFid } from "@/lib/resolve-wallet-fid"
import { escapeIlikeExact } from "@/lib/address-input"
import { getVerifiedIdentity } from "@/lib/verified-identity"
import { serviceRoleKey } from "@/lib/supabase-service-key"

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  serviceRoleKey()
)

export async function POST(request: NextRequest) {
  try {
    const __jb12 = await parseJsonBody(request)
    if (!__jb12.ok) return badJsonResponse()
    const body = __jb12.data
    const validBody = body !== null && typeof body === "object" && !Array.isArray(body)
    const { displayName, pfpUrl } = validBody ? body : { displayName: undefined, pfpUrl: undefined }
    const identity = await getVerifiedIdentity(request)
    if (!identity) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }
    // Never trust body.fid / body.walletAddress: act only on the verified caller.
    const fid: number | undefined = identity.kind === "farcaster" ? identity.fid : undefined
    const walletAddress: string | undefined = identity.kind === "wallet" ? identity.wallet : undefined

    if (!fid && !walletAddress) {
      return NextResponse.json({ error: "FID or wallet address required" }, { status: 400 })
    }

    if (!validBody) {
      return NextResponse.json({ error: "Invalid request body: expected a JSON object with displayName and optional pfpUrl" }, { status: 400 })
    }

    if (displayName === undefined || displayName === null) {
      return NextResponse.json({ error: "Display name is required" }, { status: 400 })
    }
    if (typeof displayName !== "string") {
      return NextResponse.json({ error: "Display name must be text" }, { status: 400 })
    }
    if (!displayName.trim()) {
      return NextResponse.json({ error: "Display name is required" }, { status: 400 })
    }
    if (pfpUrl !== undefined && pfpUrl !== null && typeof pfpUrl !== "string") {
      return NextResponse.json({ error: "Profile picture URL must be text, or null to keep the current picture" }, { status: 400 })
    }

    // Sanitize inputs
    const cleanName = (displayName as string).trim().slice(0, 50)
    const cleanPfp = typeof pfpUrl === "string" ? pfpUrl.trim().slice(0, 500) || null : null
    const normalizedWallet = walletAddress?.toLowerCase()

    // Validate pfpUrl is a real URL if provided
    if (cleanPfp) {
      try {
        const u = new URL(cleanPfp)
        if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("bad scheme")
      } catch {
        return NextResponse.json({ error: "Invalid profile picture URL" }, { status: 400 })
      }
    }

    // Only touch the picture when the client actually sent one (a name-only edit must
    // not wipe an existing avatar).
    const pfpProvided = typeof pfpUrl === "string"
    const updatePayload = {
      display_name: cleanName,
      custom_display_name: cleanName,
      ...(pfpProvided ? { pfp_url: cleanPfp, custom_pfp_url: cleanPfp } : {}),
      updated_at: new Date().toISOString(),
    }

    let data = null
    let userExists = false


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
          .select("id, fid, wallet_address, is_primary, linked_fid")
          .ilike("wallet_address", escapeIlikeExact(normalizedWallet))
          // A wallet can own several rows (shared_wallet links); .maybeSingle() errored on
          // those and the edit silently failed. Edit the primary row.
          .order("is_primary", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle()
      ).data as { id: string; fid: number; wallet_address: string | null; is_primary?: boolean | null; linked_fid?: number | null } | null

      if (existingUser && existingUser.is_primary === false && existingUser.linked_fid) {
        const primary = (
          await supabase.from("user_profiles").select("id, fid, wallet_address").eq("fid", existingUser.linked_fid).maybeSingle()
        ).data
        if (primary) existingUser = primary as typeof existingUser
      }

      if (!existingUser) {
        const candidates = walletFidCandidates(normalizedWallet)
        const { data: byCanonical } = await supabase
          .from("user_profiles")
          .select("id, fid, wallet_address")
          .in("fid", candidates)
        const rows = byCanonical ?? []
        existingUser = pickWalletFidRow(normalizedWallet, rows)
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
        } else {
          console.error("[v0] Wallet update error:", updateError)
        }
      }
    }
    

    // If no existing user found, auto-create one for wallet users
    if (!data && normalizedWallet) {
      
      // Use the resolved wallet FID (existing v1 row, otherwise v2) so a profile
      // edit lands on the SAME user_profiles row that points/claims/games use.
      const pseudoFid = await resolveWalletFid(normalizedWallet)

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
        ...(pfpProvided ? { pfp_url: cleanPfp } : {}),
        updated_at: new Date().toISOString(),
      }
      
      // Update by wallet_address (case-insensitive)
      const { error: lbError } = await supabase
        .from("user_leaderboard")
        .update(leaderboardUpdate)
        .ilike("wallet_address", walletToSync)
      
      if (lbError) {
      } else {
      }
      
      // Also update user_points table
      await supabase
        .from("user_points")
        .update({
          display_name: cleanName,
          ...(pfpProvided ? { pfp_url: cleanPfp } : {}),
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
