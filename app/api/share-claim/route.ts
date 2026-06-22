import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { pointsDatabase } from "@/lib/database"

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

const SHARE_POINTS = 75

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const userFid = body.fid || body.userFid
    const claimTxHash = body.claimTxHash

    if (!userFid) {
      return NextResponse.json({ error: "FID required" }, { status: 400 })
    }

    // Check if this FID already shared today
    const { data: existingShare } = await supabase
      .from("claim_shares")
      .select("id")
      .eq("fid", userFid)
      .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      .limit(1)

    if (existingShare && existingShare.length > 0) {
      return NextResponse.json({
        success: false,
        error: "You already earned share points today. Come back tomorrow!",
        alreadyShared: true,
      })
    }

    // Award points
    const user = await pointsDatabase.getUser(userFid)
    const currentPoints = user?.available_points || 0
    await pointsDatabase.updateUser(userFid, {
      available_points: currentPoints + SHARE_POINTS,
    })

    // Log the share
    await supabase.from("claim_shares").insert({
      fid: userFid,
      claim_tx_hash: claimTxHash || null,
      points_awarded: SHARE_POINTS,
    })

    console.log(`Share points awarded: FID ${userFid} +${SHARE_POINTS}`)

    return NextResponse.json({
      success: true,
      pointsAwarded: SHARE_POINTS,
      newTotal: currentPoints + SHARE_POINTS,
    })
  } catch (error) {
    console.error("Share-claim error:", error)
    return NextResponse.json({ error: "Failed to award share points" }, { status: 500 })
  }
}
