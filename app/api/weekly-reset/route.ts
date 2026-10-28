import { type NextRequest, NextResponse } from "next/server"
import { supabaseServiceRole } from "@/lib/supabase-server"
import { authorizeNotificationSender } from "@/lib/notification-auth"

// This endpoint is called by Vercel cron every Sunday at 04:00 UTC (midnight EDT)
// Schedule: "0 4 * * 0" in vercel.json
export async function GET(request: NextRequest) {
  // Requires Authorization: Bearer $CRON_SECRET (Vercel Cron sends it automatically).
  // Fails closed when CRON_SECRET is unset.
  const unauthorized = authorizeNotificationSender(request)
  if (unauthorized) return unauthorized
  // Check if this is a legitimate cron request
  const isVercelCron = Boolean(request.headers.get("x-vercel-cron-schedule"))
  try {
    const startTime = new Date().toISOString()
    const dayOfWeek = new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })

    // Verify environment variables are available
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error("Missing Supabase environment variables")
    }

    // Get all users with available points
    const { data: users, error: usersError } = await supabaseServiceRole
      .from("user_profiles")
      .select("fid, available_points")
      .gt("available_points", 0)

    if (usersError) {
      console.error("Error fetching users:", usersError)
      return NextResponse.json(
        { error: "Failed to fetch users", details: usersError.message },
        { status: 500 }
      )
    }

    if (!users || users.length === 0) {
      return NextResponse.json({ 
        resetCount: 0, 
        message: "No users to reset",
        timestamp: new Date().toISOString(),
        success: true 
      })
    }


    // Reset all users' available points to 0
    const resetResult = await supabaseServiceRole
      .from("user_profiles")
      .update({
        available_points: 0,
        points_last_reset: new Date().toISOString(),
        last_activity: new Date().toISOString(),
      })
      .gt("available_points", 0)

    if (resetResult.error) {
      console.error("[v0] Error resetting points:", resetResult.error)
      return NextResponse.json(
        { error: "Failed to reset points", details: resetResult.error.message },
        { status: 500 }
      )
    }


    // Also reset in user_points table
    const userPointsResult = await supabaseServiceRole
      .from("user_points")
      .update({
        available_points: 0,
        points_last_reset: new Date().toISOString(),
      })
      .gt("available_points", 0)


    // Also reset in user_leaderboard table
    const leaderboardResult = await supabaseServiceRole
      .from("user_leaderboard")
      .update({
        available_points: 0,
        updated_at: new Date().toISOString(),
      })
      .gt("available_points", 0)


    // Log the reset activity for each user
    const activities = users.map((user: any) => ({
      fid: user.fid,
      activity_type: "weekly_reset",
      points_earned: 0,
      metadata: {
        previous_points: user.available_points,
        reset_reason: "Sunday midnight reset",
        reset_at: new Date().toISOString(),
      },
    }))

    await supabaseServiceRole.from("user_activities").insert(activities)

    const resetCount = users.length

    return NextResponse.json({
      success: true,
      resetCount,
      message: `Weekly reset completed for ${resetCount} users`,
      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error("Weekly reset error:", error)
    return NextResponse.json(
      { error: "Internal server error", details: String(error) },
      { status: 500 }
    )
  }
}
