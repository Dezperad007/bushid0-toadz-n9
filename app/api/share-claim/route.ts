import { type NextRequest, NextResponse } from "next/server"
import { resolvePointsFid } from "@/lib/canonical-points-fid"
import { pointsDatabase, supabase } from "@/lib/database"

const SHARE_POINTS = 75

export async function POST(request: NextRequest) {
  try {
    // Farcaster Quick Auth or a SIWE wallet session. Body fid is ignored.
    const resolved = await resolvePointsFid(request)
    if (!resolved) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }
    const userFid = resolved.fid

    // A stale weekly window must expire before new share points are added,
    // otherwise the next points read wipes the reward that was just credited.
    await pointsDatabase.checkWeeklyReset(userFid)

    const body = await request.json().catch(() => ({}))
    const claimTxHash = typeof body.claimTxHash === "string" ? body.claimTxHash : null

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
