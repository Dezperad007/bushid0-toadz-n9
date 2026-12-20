import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { verifySIWESignature, consumeSignatureNonce, isNonceUsed, type SIWEMessage } from "@/lib/siwe-utils"
import { supabaseServiceRole } from "@/lib/supabase-server"
import { isWalletBlocked } from "@/lib/wallet-blocklist"
import { pickWalletFidRow, walletFidCandidates, walletRowBelongsTo } from "@/lib/wallet-fid"
import { resolveWalletFid } from "@/lib/resolve-wallet-fid"
import { createWalletSessionToken, WALLET_SESSION_COOKIE, walletSessionCookieOptions } from "@/lib/wallet-session"

/**
 * POST /api/auth/siwe/verify
 * Verifies a SIWE signature and creates/links a wallet user
 */
export async function POST(request: NextRequest) {
  try {
    const __jb13 = await parseJsonBody(request)
    if (!__jb13.ok) return badJsonResponse()
    const { message, signature } = __jb13.data

    if (!message || !signature) {
      return NextResponse.json(
        { error: "Missing message or signature" },
        { status: 400 },
      )
    }

    const siweMessage: SIWEMessage = message
    const address = siweMessage.address.toLowerCase()

    // Check if wallet is blocked
    if (isWalletBlocked(address)) {
      console.error(`[v0] Blocked wallet attempted SIWE login: ${address}`)
      return NextResponse.json(
        { error: "Wallet is not authorized" },
        { status: 403 },
      )
    }

    // Check for replay attacks
    const nonceUsed = await isNonceUsed(siweMessage.nonce)
    if (nonceUsed) {
      return NextResponse.json(
        { error: "Nonce has already been used - possible replay attack" },
        { status: 400 },
      )
    }

    // Verify the signature
    const verification = await verifySIWESignature(siweMessage, signature)
    if (!verification.valid) {
      console.error("[v0] SIWE signature verification failed:", verification.error)
      return NextResponse.json(
        { error: verification.error || "Invalid signature" },
        { status: 400 },
      )
    }

    // Atomically consume the nonce (unique index) -- closes the check-then-store race
    const consumed = await consumeSignatureNonce(address, siweMessage.nonce, signature, siweMessage)
    if (consumed === "replay") {
      return NextResponse.json({ error: "Nonce has already been used - possible replay attack" }, { status: 400 })
    }
    if (consumed !== "ok") {
      console.error("[v0] Failed to store signature")
      return NextResponse.json({ error: "Failed to process signature" }, { status: 500 })
    }

    // Find or create user profile with wallet (address first, then v1/v2 fid)
    // A linked wallet can sit on two rows (primary + wallet pseudo-FID), and
    // stored addresses are not always lowercase. maybeSingle() fails on either.
    const walletRows = (
      await supabaseServiceRole
        .from("user_profiles")
        .select("id, fid, wallet_address, wallet_address_verified, is_primary, linked_fid")
        .ilike("wallet_address", address)
    ).data ?? []
    let existingUser: {
      id: string
      fid: number
      wallet_address: string | null
      wallet_address_verified: boolean | null
    } | null =
      walletRows.find((row) => row.is_primary !== false) ??
      walletRows.find((row) => row.linked_fid) ??
      walletRows[0] ??
      null

    if (!existingUser) {
      const candidates = walletFidCandidates(address)
      const { data: byFid, error: fidErr } = await supabaseServiceRole
        .from("user_profiles")
        .select("id, fid, wallet_address, wallet_address_verified")
        .in("fid", candidates)
      if (fidErr && fidErr.code !== "PGRST116") {
        console.error("[v0] Error fetching user:", fidErr)
        return NextResponse.json({ error: "Database error" }, { status: 500 })
      }
      const rows = byFid ?? []
      // Only a row bound to this wallet (or still unbound) is reused; a colliding
      // legacy FID owned by another wallet is never taken over.
      existingUser = pickWalletFidRow(address, rows)
    }

    let userId: string
    let newUser = false

    if (existingUser) {
      // User already exists - verify wallet is marked as verified
      if (!existingUser.wallet_address_verified || !existingUser.wallet_address) {
        // Bind an unbound legacy row to the wallet that just proved ownership, so
        // later lookups require this exact wallet.
        await supabaseServiceRole
          .from("user_profiles")
          .update({ wallet_address_verified: true, ...(existingUser.wallet_address ? {} : { wallet_address: address }) })
          .eq("id", existingUser.id)
      }
      userId = existingUser.id
    } else {
      // Create new wallet-based user under the v2 namespace (or existing v1).
      const pseudoFid = await resolveWalletFid(address)

      const { data: newUserData, error: createError } = await supabaseServiceRole
        .from("user_profiles")
        .insert([
          {
            fid: pseudoFid,
            wallet_address: address,
            wallet_address_verified: true,
            auth_method: "wallet",
            username: `wallet-${address.slice(2, 8)}`,
          },
        ])
        .select("id")
        .single()

      if (createError && createError.code === "23505") {
        // A row already exists under the canonical pseudo-FID (created by the
        // points system before the wallet signed in) -- link it instead.
        const { data: current } = await supabaseServiceRole
          .from("user_profiles")
          .select("id, fid, wallet_address")
          .eq("fid", pseudoFid)
          .maybeSingle()
        if (current && !walletRowBelongsTo(current, address)) {
          console.error("[SECURITY] SIWE link refused: pseudo-FID row is bound to a different wallet")
          return NextResponse.json({ error: "Wallet account conflict. Please contact support." }, { status: 409 })
        }
        const { data: linked, error: linkError } = await supabaseServiceRole
          .from("user_profiles")
          .update({ wallet_address: address, wallet_address_verified: true })
          .eq("fid", pseudoFid)
          .select("id")
          .single()
        if (linkError || !linked) {
          console.error("[v0] Error linking user profile:", linkError)
          return NextResponse.json({ error: "Failed to create user" }, { status: 500 })
        }
        userId = linked.id
      } else if (createError || !newUserData) {
        console.error("[v0] Error creating user profile:", createError)
        return NextResponse.json({ error: "Failed to create user" }, { status: 500 })
      } else {
        userId = newUserData.id
        newUser = true
      }

      // Initialize points for new wallet user
      await supabaseServiceRole
        .from("user_points")
        .insert([
          {
            fid: pseudoFid,
            wallet_address: address,
            available_points: 0,
            claimed_tokens: 0,
            total_value_claimed: 0,
          },
        ])
    }

    // Log the authentication in user_activities
    await supabaseServiceRole
      .from("user_activities")
      .insert([
        {
          fid: existingUser?.fid || (await resolveWalletFid(address)),
          activity_type: "wallet_auth",
          points_earned: 0,
          metadata: {
            wallet_address: address,
            chain_id: siweMessage.chainId,
            new_user: newUser,
          },
        },
      ])

    const sessionToken = createWalletSessionToken(address)
    if (!sessionToken) {
      console.error("[v0] SESSION_SECRET missing or too short (>=32 chars); cannot issue wallet session")
      return NextResponse.json({ error: "Wallet sessions are not configured" }, { status: 503 })
    }

    const res = NextResponse.json({
      success: true,
      user: {
        id: userId,
        wallet_address: address,
        verified: true,
        new_user: newUser,
      },
      // Same signed token as the cookie, for the X-Wallet-Session header fallback.
      sessionToken,
      message: newUser ? "Welcome! Your wallet is now connected." : "Wallet verified successfully.",
    })
    res.cookies.set(WALLET_SESSION_COOKIE, sessionToken, walletSessionCookieOptions)
    return res
  } catch (error) {
    console.error("[v0] SIWE verification error:", error)
    return NextResponse.json(
      { error: "Authentication failed" },
      { status: 500 },
    )
  }
}
