import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { getVerifiedFid } from "@/lib/verified-identity"

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

const SHARE_POINTS = 75

export async function POST(request: NextRequest) {
  try {
    // Identity comes ONLY from a verified Quick Auth JWT (body fid is ignored).
    const userFid = await getVerifiedFid(request)
    if (!userFid) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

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

    console.log(`Share points awarded: FID ${userFid} +${SHARE_POINTS}`)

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
