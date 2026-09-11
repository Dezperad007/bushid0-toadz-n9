import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
const NEYNAR_API_KEY = process.env.NEYNAR_API_KEY

// GET: Debug endpoint to check notification system status
// URL: https://toadtracker.vercel.app/api/notification-debug
export async function GET() {
  const debug: Record<string, any> = {
    timestamp: new Date().toISOString(),
    environment: {},
    database: {},
    neynarApi: {},
    recommendations: [],
  }

  // Check environment variables
  debug.environment = {
    NEYNAR_API_KEY: NEYNAR_API_KEY ? `${NEYNAR_API_KEY.slice(0, 8)}...` : "MISSING",
    NEXT_PUBLIC_BASE_URL: process.env.NEXT_PUBLIC_BASE_URL || "NOT SET",
    CRON_SECRET: process.env.CRON_SECRET ? "SET" : "NOT SET",
    SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ? "SET" : "NOT SET",
  }

  // Check database tables
  try {
    // Count Farcaster users
    const { count: farcasterUsers } = await supabase
      .from("user_profiles")
      .select("*", { count: "exact", head: true })
      .gt("fid", 0)
      .lt("fid", 2000000)

    // Count wallet users
    const { count: walletUsers } = await supabase
      .from("user_profiles")
      .select("*", { count: "exact", head: true })
      .not("wallet_address_verified", "is", null)

    // Check notification_tokens table
    const { count: notificationTokens } = await supabase
      .from("notification_tokens")
      .select("*", { count: "exact", head: true })
      .eq("enabled", true)

    // Check wallet_notifications table
    const { count: walletNotifications } = await supabase
      .from("wallet_notifications")
      .select("*", { count: "exact", head: true })
      .eq("notification_enabled", true)

    // Get sample FIDs
    const { data: sampleFids } = await supabase
      .from("user_profiles")
      .select("fid, username, display_name")
      .gt("fid", 0)
      .lt("fid", 2000000)
      .limit(5)

    debug.database = {
      farcasterUsersCount: farcasterUsers || 0,
      walletUsersCount: walletUsers || 0,
      notificationTokensEnabled: notificationTokens || 0,
      walletNotificationsEnabled: walletNotifications || 0,
      sampleFarcasterUsers: sampleFids || [],
    }
  } catch (error: any) {
    debug.database = { error: error.message }
  }

  // Test Neynar API connectivity
  if (NEYNAR_API_KEY) {
    try {
      // Just test the API key is valid by making a simple request
      const response = await fetch("https://api.neynar.com/v2/farcaster/frame/notifications/list", {
        method: "GET",
        headers: {
          "x-api-key": NEYNAR_API_KEY,
        },
      })

      debug.neynarApi = {
        connected: response.ok,
        status: response.status,
        statusText: response.statusText,
      }

      if (response.ok) {
        const data = await response.json()
        debug.neynarApi.recentCampaigns = data.notifications?.length || 0
      } else {
        const errorText = await response.text()
        debug.neynarApi.error = errorText.slice(0, 200)
      }
    } catch (error: any) {
      debug.neynarApi = { error: error.message }
    }
  } else {
    debug.neynarApi = { error: "NEYNAR_API_KEY not set" }
  }

  // Generate recommendations
  if (!NEYNAR_API_KEY) {
    debug.recommendations.push("Set NEYNAR_API_KEY environment variable")
  }
  if (debug.database.farcasterUsersCount === 0) {
    debug.recommendations.push("No Farcaster users found - users need to sign in via Farcaster")
  }
  if (debug.database.notificationTokensEnabled === 0) {
    debug.recommendations.push("No notification tokens stored - this is normal if using Neynar (they manage tokens)")
  }
  if (!debug.neynarApi.connected && NEYNAR_API_KEY) {
    debug.recommendations.push("Neynar API connection failed - check API key validity")
  }

  debug.recommendations.push(
    "For Farcaster notifications: Users must 'Add' the mini app in Warpcast first",
    "For Coinbase Wallet: Push notifications not yet supported (only in-app notifications)",
    "Cron job runs at 08:00 UTC daily - check Vercel dashboard for logs",
    "Manual sends go through POST /api/send-notification with Authorization: Bearer <CRON_SECRET>"
  )

  return NextResponse.json(debug)
}
