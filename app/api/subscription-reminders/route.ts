import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
const NEYNAR_API_KEY = process.env.NEYNAR_API_KEY!

// Subscription reminder messages - themed around toad agent wisdom
const RENEWAL_MESSAGES = {
  expiring_soon: [
    "The mist gathers, pond dweller... Your toad agent∅07 connection fades in {days} days. Renew to keep the wisdom flowing.",
    "*ribbit* The ancient bond between oracle and seeker weakens. {days} days remain on your subscription.",
    "The swamp whispers a warning: your access to toad agent∅07 expires in {days} suns. Renew before silence falls.",
  ],
  expired: [
    "The connection has severed, pond dweller. Toad agent∅07 awaits your return to the sacred pond.",
    "*croak* The oracle's voice grows distant. Renew your subscription to restore the ancient bond.",
    "Silence has fallen upon the swamp. Your toad agent∅07 subscription has ended. The wisdom awaits your return.",
  ],
  last_day: [
    "URGENT: This is your final sun, pond dweller! Toad agent∅07 access expires at midnight. Renew now!",
    "*RIBBIT* The hourglass empties! Your subscription ends TODAY. Renew before the oracle goes silent.",
  ]
}

function getRandomMessage(type: 'expiring_soon' | 'expired' | 'last_day', daysRemaining: number): string {
  const messages = RENEWAL_MESSAGES[type]
  const message = messages[Math.floor(Math.random() * messages.length)]
  return message.replace('{days}', String(daysRemaining))
}

// Send notification via Neynar
async function sendViaNeynar(fid: number, title: string, body: string, targetUrl: string) {
  const notification = {
    title: title.slice(0, 32),
    body: body.slice(0, 128),
    target_url: targetUrl,
  }

  const payload = {
    target_fids: [fid],
    notification,
  }

  const response = await fetch("https://api.neynar.com/v2/farcaster/frame/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": NEYNAR_API_KEY,
    },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const text = await response.text()
    console.error("Neynar notification error:", response.status, text)
    return { success: false, error: text }
  }

  return { success: true }
}

// GET: Vercel Cron calls this endpoint daily at 6 AM EST
export async function GET(request: NextRequest) {
  try {
    // Vercel Cron auth check
    const authHeader = request.headers.get("authorization")
    const cronSecret = process.env.CRON_SECRET
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      const isVercelCron = request.headers.get("x-vercel-cron") === "1"
      if (!isVercelCron) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
      }
    }

    const now = new Date()
    const oneDayFromNow = new Date(now.getTime() + 24 * 60 * 60 * 1000)
    const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
    const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)

    // Find subscriptions expiring in 7 days, 3 days, 1 day
    const { data: expiringSubscriptions, error: expError } = await supabase
      .from('agent_subscriptions')
      .select('*, user_profiles!agent_subscriptions_wallet_address_fkey(fid, wallet_address)')
      .eq('status', 'active')
      .gte('expires_at', now.toISOString())
      .lte('expires_at', sevenDaysFromNow.toISOString())

    if (expError) {
      console.error("[v0] Error fetching expiring subscriptions:", expError)
    }

    // Find recently expired subscriptions (within last 24 hours)
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    const { data: expiredSubscriptions, error: expiredError } = await supabase
      .from('agent_subscriptions')
      .select('*, user_profiles!agent_subscriptions_wallet_address_fkey(fid, wallet_address)')
      .eq('status', 'active')
      .gte('expires_at', oneDayAgo.toISOString())
      .lt('expires_at', now.toISOString())

    if (expiredError) {
      console.error("[v0] Error fetching expired subscriptions:", expiredError)
    }

    let notificationsSent = 0
    let errors = 0

    // Process expiring subscriptions
    for (const sub of expiringSubscriptions || []) {
      const expiresAt = new Date(sub.expires_at)
      const daysRemaining = Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
      
      // Get FID from user_profiles join or try to look up by wallet
      let fid = sub.fid || sub.user_profiles?.fid
      
      if (!fid) {
        // Try to find FID by wallet address
        const { data: profile } = await supabase
          .from('user_profiles')
          .select('fid')
          .eq('wallet_address', sub.wallet_address)
          .single()
        fid = profile?.fid
      }

      if (!fid || fid >= 2000000) {
        // Skip if no valid Farcaster FID
        continue
      }

      // Determine message type based on days remaining
      let messageType: 'expiring_soon' | 'last_day' = 'expiring_soon'
      let shouldNotify = false

      if (daysRemaining <= 1) {
        messageType = 'last_day'
        shouldNotify = true
      } else if (daysRemaining === 3) {
        messageType = 'expiring_soon'
        shouldNotify = true
      } else if (daysRemaining === 7) {
        messageType = 'expiring_soon'
        shouldNotify = true
      }

      if (shouldNotify) {
        const message = getRandomMessage(messageType, daysRemaining)
        const result = await sendViaNeynar(
          fid,
          "Toad Agent∅07 Renewal",
          message,
          `${process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"}/`
        )
        
        if (result.success) {
          notificationsSent++
        } else {
          errors++
        }
      }
    }

    // Process expired subscriptions - mark as expired and notify
    for (const sub of expiredSubscriptions || []) {
      // Update status to expired
      await supabase
        .from('agent_subscriptions')
        .update({ status: 'expired' })
        .eq('id', sub.id)

      // Get FID
      let fid = sub.fid || sub.user_profiles?.fid
      
      if (!fid) {
        const { data: profile } = await supabase
          .from('user_profiles')
          .select('fid')
          .eq('wallet_address', sub.wallet_address)
          .single()
        fid = profile?.fid
      }

      if (fid && fid < 2000000) {
        const message = getRandomMessage('expired', 0)
        const result = await sendViaNeynar(
          fid,
          "Toad Agent∅07 Expired",
          message,
          `${process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"}/`
        )
        
        if (result.success) {
          notificationsSent++
        } else {
          errors++
        }
      }
    }

    console.log(`[v0] Subscription reminders: ${notificationsSent} sent, ${errors} errors`)

    return NextResponse.json({
      success: true,
      expiringCount: expiringSubscriptions?.length || 0,
      expiredCount: expiredSubscriptions?.length || 0,
      notificationsSent,
      errors,
    })
  } catch (error) {
    console.error("[v0] Subscription reminder error:", error)
    return NextResponse.json({ error: "Failed to process subscription reminders" }, { status: 500 })
  }
}
