import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { sendBaseAppNotifications, sendBaseDashboardNotifications } from "@/lib/base-app-notifications"

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
const NEYNAR_API_KEY = process.env.NEYNAR_API_KEY!

// Mystical notification messages -- themed around gathering points and elemental discovery
const MYSTICAL_MESSAGES = [
  "The ancient scroll glows faintly... your points await gathering beneath the mist.",
  "A whisper through the reeds: the elements stir. Reveal today's hidden data before the fog returns.",
  "The elemental dice have been reforged. Return to the sacred tracker and test your fortune.",
  "Something moves beneath still water. The toads sense unclaimed points rippling through the chain.",
  "Dawn breaks over the marshlands. New mysteries inscribed in the ledger await your discovery.",
  "The three elements pulse in rhythm. TOBY, TABOSHI, PATIENCE -- one calls your name today.",
  "An ancient toad carved this truth: those who return daily inherit the deepest treasures.",
  "The mist parts to reveal a hidden path. Your daily gathering awaits at the end of the trail.",
  "The council of elders left something for you at the gate. Return to the tracker to claim it.",
  "Stars align above the sacred pond. The cosmos whispers: today's points hold unusual power.",
  "A sealed letter arrived by raven. Its contents: coordinates to your next elemental claim.",
  "The old growth forest hums with energy. Somewhere within, your uncollected points take root.",
  "The bushido code demands discipline. The disciplined toad gathers daily, and daily is rewarded.",
  "Echoes from the deep: an element you have never claimed before may surface today.",
  "The keeper of the chain inscribed your name. Return before sundown to accept the offering.",
]

function getRandomMessage(): string {
  return MYSTICAL_MESSAGES[Math.floor(Math.random() * MYSTICAL_MESSAGES.length)]
}

// Generate a shareable notification URL with pre-filled cast text
function getShareableNotificationUrl(message: string, baseUrl: string): string {
  const castText = encodeURIComponent(`${message}\n\nJoin the Bushido Toadz at ${baseUrl}`)
  // Returns URL that can be shared or opened directly - the target_url in notification
  // will include a share param that the frontend can parse to show share options
  return `${baseUrl}/?notif=daily&share=1`
}

// Neynar's send notification API
async function sendViaNeynar(fids: number[], title: string, body: string, targetUrl: string, notificationUuid?: string) {
  console.log("[v0] sendViaNeynar called with:", { fidsCount: fids.length, title, targetUrl })
  
  const notification: Record<string, string> = {
    title: title.slice(0, 32),
    body: body.slice(0, 128),
    target_url: targetUrl,
  }
  if (notificationUuid) notification.uuid = notificationUuid

  // target_fids: empty array = all users with notifications enabled
  // Per Neynar docs: "Pass an empty array for target_fids to start with the set of all FIDs"
  const payload = {
    target_fids: fids.length > 0 ? fids : [],
    notification,
  }

  console.log("[v0] Neynar payload:", JSON.stringify(payload).slice(0, 500))

  const response = await fetch("https://api.neynar.com/v2/farcaster/frame/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": NEYNAR_API_KEY,
    },
    body: JSON.stringify(payload),
  })

  const responseText = await response.text()
  console.log("[v0] Neynar response:", response.status, responseText.slice(0, 500))

  if (!response.ok) {
    console.error("[v0] Neynar notification error:", response.status, responseText)
    return { success: false, error: responseText, status: response.status }
  }

  try {
    const result = JSON.parse(responseText)
    console.log("[v0] Neynar success:", {
      campaignId: result.campaign_id,
      successCount: result.success_count,
      failureCount: result.failure_count,
      notAttempted: result.not_attempted_count
    })
    return { success: true, data: result }
  } catch {
    return { success: true, data: { raw: responseText } }
  }
}

// GET: Vercel Cron calls this endpoint
export async function GET(request: NextRequest) {
  console.log("[v0] Daily notifications endpoint called")
  console.log("[v0] NEYNAR_API_KEY present:", !!NEYNAR_API_KEY)
  
  try {
    // Vercel Cron auth check - allow Vercel cron jobs to run
    const authHeader = request.headers.get("authorization")
    const cronSecret = process.env.CRON_SECRET
    const isVercelCron = request.headers.get("x-vercel-cron") === "1"
    
    console.log("[v0] Auth check:", { 
      hasAuthHeader: !!authHeader, 
      hasCronSecret: !!cronSecret, 
      isVercelCron 
    })
    
    // Allow access if: Vercel cron header present OR valid auth header OR no CRON_SECRET configured
    const isAuthorized = isVercelCron || !cronSecret || authHeader === `Bearer ${cronSecret}`
    
    if (!isAuthorized) {
      console.log("[v0] Unauthorized access attempt")
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    // Get all users who have played the game (both Farcaster FID and wallet users)
    // Neynar manages Farcaster token storage -- we notify FID-based users
    // Wallet users will be supported when Base.dev notifications API becomes available
    const { data: users, error } = await supabase
      .from("user_profiles")
      .select("fid, wallet_address, wallet_address_verified, auth_method")
      .gt("fid", 0) // Get all users

    if (error) {
      console.error("[v0] Error fetching users:", error)
      return NextResponse.json({ error: "Failed to fetch users" }, { status: 500 })
    }

    console.log(`[v0] Total users fetched: ${users?.length || 0}`)

    // Separate Farcaster and wallet users
    const farcasterUsers = users
      .filter((u: any) => u.fid && u.fid > 0 && u.fid < 2000000) // Real Farcaster FIDs are < 2000000
      .map((u: any) => u.fid)

    const walletUsers = users
      .filter((u: any) => u.wallet_address_verified && u.wallet_address)
      .map((u: any) => ({
        address: u.wallet_address,
        authMethod: u.auth_method,
      }))

    console.log(`[v0] Farcaster FIDs to notify:`, farcasterUsers.slice(0, 10), farcasterUsers.length > 10 ? `... and ${farcasterUsers.length - 10} more` : '')
    console.log(`[v0] Wallet users count: ${walletUsers.length}`)
    console.log(`[v0] Sending notifications to ${farcasterUsers.length} Farcaster users and ${walletUsers.length} wallet users`)

    // Send to ALL users who added the mini app + enabled notifications (Farcaster AND Base App).
    // We pass an EMPTY target_fids array, which Neynar documents as "all subscribers".
    // This is more reliable than passing only the FIDs we happen to have in our DB:
    // Base App users and anyone whose real FID isn't stored (or was saved as a 2M+ wallet
    // pseudo-FID) would otherwise be skipped. Neynar still only delivers to users who
    // actually enabled notifications, so this never spams non-subscribers.
    let neynarResult = { success: false, error: null as any }
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

    const message = getRandomMessage()
    const shareableUrl = getShareableNotificationUrl(message, baseUrl)

    neynarResult = await sendViaNeynar(
      [], // empty = broadcast to every subscriber Neynar tracks for this app
      "Mystical Reminder 🏯",
      message,
      shareableUrl,
    )
    console.log(`[v0] Neynar notification result:`, neynarResult)
    console.log(`[v0] (DB has ${farcasterUsers.length} known Farcaster FIDs for reference)`)

    // Base App: NOT relayed by Neynar. Send directly to stored Base App tokens
    // via the standard Mini App notification protocol (POST to each token's url).
    let baseAppResult = { attempted: 0, successful: 0, invalid: 0, rateLimited: 0, errors: [] as string[] }
    try {
      baseAppResult = await sendBaseAppNotifications({
        title: "Mystical Reminder 🏯",
        body: message,
        targetUrl: shareableUrl,
        // Unique per send so hosts de-duplicate correctly.
        notificationId: `daily-${new Date().toISOString().slice(0, 10)}-${Date.now()}`,
      })
      console.log(`[v0] Base App notification result:`, baseAppResult)
    } catch (baseErr) {
      console.error("[v0] Base App notification error:", baseErr)
    }

    // Base App via the OFFICIAL Base Dashboard Notifications API. This reaches Base
    // App users who pinned the app + enabled notifications, with opt-in managed by
    // Base server-side (no local token storage). Runs independently of the legacy
    // token-protocol send above so either channel can deliver.
    let baseDashboardResult = {
      configured: false,
      audience: 0,
      attempted: 0,
      sent: 0,
      failed: 0,
      errors: [] as string[],
    }
    try {
      baseDashboardResult = await sendBaseDashboardNotifications({
        title: "Mystical Reminder 🏯",
        message,
        targetPath: "/?notif=daily&share=1",
      })
      console.log(`[v0] Base Dashboard notification result:`, baseDashboardResult)
    } catch (dashErr) {
      console.error("[v0] Base Dashboard notification error:", dashErr)
    }

    // For wallet users, update last_notification_at timestamp
    // The wallet_notifications table tracks registration, not individual notifications
    if (walletUsers.length > 0) {
      const walletAddresses = walletUsers.map((u: any) => u.address.toLowerCase())
      
      // Update last_notification_at for all registered wallet users
      const { error: walletNotifError } = await supabase
        .from("wallet_notifications")
        .update({ last_notification_at: new Date().toISOString() })
        .in("wallet_address", walletAddresses)
        .eq("notification_enabled", true)

      if (walletNotifError) {
        console.error("[v0] Error updating wallet notifications:", walletNotifError)
      } else {
        console.log(`[v0] Updated notification timestamp for ${walletUsers.length} wallet users`)
      }
    }

    return NextResponse.json({
      success: neynarResult.success || baseAppResult.successful > 0 || baseDashboardResult.sent > 0,
      farcasterUsersNotified: farcasterUsers.length,
      baseAppNotified: baseAppResult.successful,
      baseAppAttempted: baseAppResult.attempted,
      baseDashboardNotified: baseDashboardResult.sent,
      baseDashboardAudience: baseDashboardResult.audience,
      walletUsersQueued: walletUsers.length,
      message:
        `Farcaster via Neynar (${farcasterUsers.length} known FIDs); ` +
        `Base App token send: ${baseAppResult.successful}/${baseAppResult.attempted}; ` +
        `Base Dashboard send: ${baseDashboardResult.sent}/${baseDashboardResult.audience} opted-in`,
      neynarResponse: neynarResult.data || neynarResult.error,
      baseAppResult,
      baseDashboardResult,
    })
  } catch (error) {
    console.error("Daily notification error:", error)
    return NextResponse.json({ error: "Failed to send notifications" }, { status: 500 })
  }
}

// POST: Manual trigger (same logic)
export async function POST(request: NextRequest) {
  return GET(request)
}
