import { type NextRequest, NextResponse } from "next/server"
import { resolvePointsFid } from "@/lib/canonical-points-fid"
import { pointsDatabase, supabase } from "@/lib/database"
import { normalizeTxHash } from "@/lib/claim-fee-verify"

const SHARE_POINTS = 75

export async function POST(request: NextRequest) {
  try {
    // Farcaster Quick Auth or a SIWE wallet session. Body fid is ignored.
    const resolved = await resolvePointsFid(request)
    if (!resolved) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }
    const userFid = resolved.fid

    const body = await request.json().catch(() => ({}))
    const claimTxHash = normalizeTxHash(body.claimTxHash)
    if (!claimTxHash) {
      return NextResponse.json(
        { error: "A valid claim transaction hash is required to earn share points." },
        { status: 400 },
      )
    }

    // Verify a real recorded token_claims row exists and belongs to this authenticated user.
    const { data: matchingClaims, error: claimLookupErr } = await supabase
      .from("token_claims")
      .select("id, fid, transaction_hash, distribution_tx_hash")
      .eq("fid", userFid)
      .or(`transaction_hash.ilike.${claimTxHash},distribution_tx_hash.ilike.${claimTxHash}`)
      .limit(1)

    if (claimLookupErr) {
      console.error("Share-claim lookup error:", claimLookupErr)
      return NextResponse.json({ error: "Could not verify claim." }, { status: 500 })
    }

    if (!matchingClaims || matchingClaims.length === 0) {
      return NextResponse.json(
        { error: "No matching claim found for your account." },
        { status: 400 },
      )
    }

    // Idempotency: each claim transaction can only earn share points once.
    const { data: existingShareForTx, error: existingShareErr } = await supabase
      .from("claim_shares")
      .select("id")
      .ilike("claim_tx_hash", claimTxHash)
      .limit(1)

    if (existingShareErr) {
      console.error("Share-claim dedup lookup error:", existingShareErr)
      return NextResponse.json({ error: "Could not verify share status." }, { status: 500 })
    }

    if (existingShareForTx && existingShareForTx.length > 0) {
      return NextResponse.json({
        success: false,
        error: "You already earned share points for this claim.",
        alreadyShared: true,
      })
    }

    // A stale weekly window must expire before new share points are added,
    // otherwise the next points read wipes the reward that was just credited.
    await pointsDatabase.checkWeeklyReset(userFid)

    // Atomic: insert today's share row (unique per fid per UTC day) and increment
    // available_points in one transaction. Returns null if already shared today.
    const { data: newTotal, error } = await supabase.rpc("award_share_points", {
      p_fid: userFid,
      p_points: SHARE_POINTS,
      p_claim_tx_hash: claimTxHash,
    })

    if (error) {
      console.error("Share-claim rpc error:", error)
      return NextResponse.json({ error: "Failed to award share points" }, { status: 500 })
    }

    if (newTotal === null || newTotal === undefined) {
      return NextResponse.json({
        success: false,
        error: "You already earned share points today. Come back tomorrow!",
        alreadyShared: true,
      })
    }

    // award_share_points credits available_points only. Leaderboard totals read
    // total_points, so the same reward has to land there too.
    const user = await pointsDatabase.getUser(userFid)
    if (user) {
      await pointsDatabase.updateUser(userFid, {
        total_points: (user.total_points || 0) + SHARE_POINTS,
      })
    }
    await supabase.from("user_activities").insert([
      {
        fid: userFid,
        activity_type: "claim_share",
        points_earned: SHARE_POINTS,
        metadata: { claimTxHash },
      },
    ])

    return NextResponse.json({
      success: true,
      pointsAwarded: SHARE_POINTS,
      newTotal: Number(newTotal),
    })
  } catch (error) {
    console.error("Share-claim error:", error)
    return NextResponse.json({ error: "Failed to award share points" }, { status: 500 })
  }
}
