import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { authorizeNotificationSender } from "@/lib/notification-auth"
import { mergeNeynarStats, pollNeynarCampaignStats, publishNeynarNotification } from "@/lib/neynar-notifications"

export const maxDuration = 30

// How long to poll Neynar campaign stats when the broadcast comes back queued.
const NEYNAR_STATS_POLL_MS = 10_000

// Send a notification to specific FIDs (or every subscriber) via Neynar (Farcaster).
// Requires `Authorization: Bearer <CRON_SECRET>`.
export async function POST(request: NextRequest) {
  const denied = authorizeNotificationSender(request)
  if (denied) return denied

  try {
    const __jb14 = await parseJsonBody(request)
    if (!__jb14.ok) return badJsonResponse()
    const { fids, fid, title, body, targetUrl } = __jb14.data

    if (!title || !body || !targetUrl) {
      return NextResponse.json({ error: "Missing required fields: title, body, targetUrl" }, { status: 400 })
    }
    if (title.length > 32) return NextResponse.json({ error: "title max 32 chars" }, { status: 400 })
    if (body.length > 128) return NextResponse.json({ error: "body max 128 chars" }, { status: 400 })

    // Accept single fid or array of fids. Empty array = send to all.
    const targetFids: number[] = fids || (fid ? [fid] : [])

    const published = await publishNeynarNotification(process.env.NEYNAR_API_KEY, {
      target_fids: targetFids,
      notification: { title, body, target_url: targetUrl },
    })
    if (!published.ok) console.error("Neynar send error:", published.error)

    // Queued broadcasts (202 + campaign_id) carry no counts: read them from campaign stats.
    const stats =
      published.ok && published.queued && published.campaignId
        ? await pollNeynarCampaignStats(process.env.NEYNAR_API_KEY, published.campaignId, Date.now() + NEYNAR_STATS_POLL_MS).catch(
            () => null,
          )
        : null
    const neynar = mergeNeynarStats(published, stats)

    return NextResponse.json({ success: neynar.ok, neynar }, { status: neynar.ok ? 200 : 502 })
  } catch (error) {
    console.error("Send notification error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
