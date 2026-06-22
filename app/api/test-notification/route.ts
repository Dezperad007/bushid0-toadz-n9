import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"

const NEYNAR_API_KEY = process.env.NEYNAR_API_KEY!
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

// GET: Hit this URL once after deploy to send a test notification to ALL users
// who have added the mini app and have notifications enabled.
// URL: https://toadtracker.vercel.app/api/test-notification
// 
// IMPORTANT: This sends to ALL Farcaster users who have enabled notifications.
// The Neynar API tracks which users have "added" your mini app - you don't need
// to store tokens yourself. Users who haven't added the app won't receive notifications.
export async function GET() {
  console.log("[v0] Test notification endpoint called")
  console.log("[v0] NEYNAR_API_KEY present:", !!NEYNAR_API_KEY)
  console.log("[v0] NEYNAR_API_KEY preview:", NEYNAR_API_KEY ? `${NEYNAR_API_KEY.slice(0, 8)}...` : "MISSING")
  
  try {
    // First, let's check how many Farcaster users we have in the database
    const { count: farcasterUserCount } = await supabase
      .from("user_profiles")
      .select("*", { count: "exact", head: true })
      .gt("fid", 0)
      .lt("fid", 2000000)
    
    console.log("[v0] Farcaster users in database:", farcasterUserCount)
    
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
    // Include share param so users can share/cast from the notification
    const shareableUrl = `${baseUrl}/?notif=daily&share=1`

    // Per Neynar docs: "Pass an empty array for target_fids to start with the set of all FIDs"
    // Empty array means "all users who have added this mini app and enabled notifications"
    const payload = {
      target_fids: [],
      notification: {
        title: "The Ancient Scroll Stirs",
        body: "A whisper from the marshlands... the elements await your return, warrior.",
        target_url: shareableUrl,
      },
    }

    console.log("[v0] Test notification payload:", JSON.stringify(payload))

    const response = await fetch("https://api.neynar.com/v2/farcaster/frame/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": NEYNAR_API_KEY,
      },
      body: JSON.stringify(payload),
    })

    const responseText = await response.text()
    console.log("Test notification response:", response.status, responseText)

    let result
    try {
      result = JSON.parse(responseText)
    } catch {
      result = { raw: responseText }
    }

    if (!response.ok) {
      return NextResponse.json({
        error: "Neynar API returned error",
        status: response.status,
        details: result,
        apiKeyPresent: !!NEYNAR_API_KEY,
        apiKeyPreview: NEYNAR_API_KEY ? `${NEYNAR_API_KEY.slice(0, 8)}...` : "MISSING",
      }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      message: "Test notification sent to all Farcaster users with notifications enabled",
      neynarResponse: result,
      stats: {
        campaignId: result.campaign_id,
        successCount: result.success_count,
        failureCount: result.failure_count,
        notAttempted: result.not_attempted_count,
      },
      debug: {
        timestamp: new Date().toISOString(),
        farcasterUsersInDb: farcasterUserCount,
        notes: [
          "success_count = users who received the notification",
          "failure_count = users where delivery failed",
          "not_attempted_count = users who haven't added the mini app or disabled notifications",
          "If success_count is 0: users need to 'Add' the mini app in Warpcast/Farcaster first",
          "Coinbase Wallet users don't receive these notifications (Farcaster only)",
        ],
      },
    })
  } catch (error: any) {
    console.error("[v0] Test notification error:", error)
    return NextResponse.json({
      error: "Failed to send test notification",
      message: error.message,
      apiKeyPresent: !!NEYNAR_API_KEY,
      apiKeyPreview: NEYNAR_API_KEY ? `${NEYNAR_API_KEY.slice(0, 8)}...` : "MISSING",
    }, { status: 500 })
  }
}
