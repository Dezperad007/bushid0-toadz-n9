import { NextRequest, NextResponse } from "next/server"
import { supabase } from "@/lib/database"

export async function GET(request: NextRequest) {
  console.log("[v0] Points system diagnostics endpoint called")

  try {
    // Check for auth token
    const authHeader = request.headers.get("authorization")
    const token = authHeader?.replace("Bearer ", "")

    let userFid: number | null = null

    // Try to get user from token if provided
    if (token) {
      const { data } = await supabase.auth.getUser(token)
      if (data.user?.user_metadata?.fid) {
        userFid = data.user.user_metadata.fid
      }
    }

    // Get FID from query params as fallback
    const fid = request.nextUrl.searchParams.get("fid")
    if (fid && !userFid) {
      userFid = parseInt(fid)
    }

    const diagnostics: any = {
      timestamp: new Date().toISOString(),
      environment: {
        supabaseUrlSet: !!process.env.SUPABASE_URL,
        supabaseKeySet: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
        sqlFunctionsAvailable: true,
      },
    }

    // Check if SQL functions exist
    try {
      const { data: functions } = await supabase.rpc("increment_user_points", {
        p_fid: 0,
        p_points: 0,
      })
      diagnostics.sqlFunctions = {
        increment_user_points: "available",
      }
    } catch (e: any) {
      diagnostics.sqlFunctions = {
        increment_user_points: `error: ${e.message}`,
      }
    }

    // Get global stats
    try {
      const { data: users } = await supabase
        .from("user_profiles")
        .select("id", { count: "exact" })

      const { data: allUsers } = await supabase
        .from("user_profiles")
        .select("total_points, available_points")

      const totalPoints = allUsers?.reduce((sum, u) => sum + (u.total_points || 0), 0) || 0
      const totalAvailable = allUsers?.reduce((sum, u) => sum + (u.available_points || 0), 0) || 0

      diagnostics.globalStats = {
        totalUsers: users?.length || 0,
        totalPointsDistributed: totalPoints,
        totalAvailablePoints: totalAvailable,
        averagePointsPerUser: users?.length ? (totalPoints / users.length).toFixed(0) : 0,
        averageAvailablePerUser: users?.length ? (totalAvailable / users.length).toFixed(0) : 0,
      }
    } catch (e: any) {
      diagnostics.globalStats = { error: e.message }
    }

    // If FID provided, get user-specific diagnostics
    if (userFid) {
      console.log(`[v0] Getting diagnostics for fid=${userFid}`)

      try {
        const { data: user } = await supabase
          .from("user_profiles")
          .select("*")
          .eq("fid", userFid)
          .single()

        if (user) {
          diagnostics.userStats = {
            fid: user.fid,
            totalPoints: user.total_points,
            availablePoints: user.available_points,
            claimedTokens: user.claimed_tokens,
            pointsLastReset: user.points_last_reset,
            lastActivity: user.last_activity,
            created: user.created_at,
            updated: user.updated_at,
          }

          // Check if ready for reset
          if (user.points_last_reset) {
            const lastReset = new Date(user.points_last_reset)
            const daysSinceReset = (Date.now() - lastReset.getTime()) / (1000 * 60 * 60 * 24)
            diagnostics.userStats.daysSinceLastReset = daysSinceReset.toFixed(1)
            diagnostics.userStats.readyForReset = daysSinceReset >= 7 && user.available_points > 0
          } else {
            diagnostics.userStats.daysSinceLastReset = "never"
            diagnostics.userStats.readyForReset = false
          }

          // Get recent activities
          try {
            const { data: activities } = await supabase
              .from("user_activities")
              .select("*")
              .eq("fid", userFid)
              .order("created_at", { ascending: false })
              .limit(5)

            diagnostics.recentActivities = activities?.map((a) => ({
              type: a.activity_type,
              points: a.points_earned,
              date: a.created_at,
            }))
          } catch (e: any) {
            diagnostics.recentActivities = { error: e.message }
          }
        } else {
          diagnostics.userStats = { error: `User not found with fid=${userFid}` }
        }
      } catch (e: any) {
        diagnostics.userStats = { error: e.message }
      }
    } else {
      diagnostics.userStats = { note: "Pass ?fid=XXX to get user-specific diagnostics" }
    }

    return NextResponse.json(diagnostics)
  } catch (error: any) {
    console.error("[v0] Diagnostics error:", error)
    return NextResponse.json(
      {
        error: "Diagnostics check failed",
        message: error.message,
      },
      { status: 500 }
    )
  }
}
