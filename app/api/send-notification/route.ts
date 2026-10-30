import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { sendBaseDashboardNotifications } from "@/lib/base-app-notifications"
import { authorizeNotificationSender } from "@/lib/notification-auth"

const NEYNAR_API_KEY = process.env.NEYNAR_API_KEY!

// Send a notification to specific FIDs via Neynar (Farcaster) AND to all opted-in
// Base App users via the official Base Dashboard Notifications API.
// Requires `Authorization: Bearer <CRON_SECRET>`.
export async function POST(request: NextRequest) {
  const denied = authorizeNotificationSender(request)
  if (denied) return denied

  try {
    const __jb14 = await parseJsonBody(request)
    if (!__jb14.ok) return badJsonResponse()
    const { fids, fid, title, body, targetUrl, targetPath } = __jb14.data

    if (!title || !body || !targetUrl) {
      return NextResponse.json({ error: "Missing required fields: title, body, targetUrl" }, { status: 400 })
    }
    if (title.length > 32) return NextResponse.json({ error: "title max 32 chars" }, { status: 400 })
    if (body.length > 128) return NextResponse.json({ error: "body max 128 chars" }, { status: 400 })

    // Accept single fid or array of fids. Empty array = send to all.
    const targetFids: number[] = fids || (fid ? [fid] : [])

    const payload = {
      target_fids: targetFids,
      notification: {
        title,
        body,
        target_url: targetUrl,
      },
    }

    const response = await fetch("https://api.neynar.com/v2/farcaster/frame/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": NEYNAR_API_KEY,
      },
      body: JSON.stringify(payload),
    })

    let neynarResult: any = null
    let neynarError: string | null = null
    if (!response.ok) {
      neynarError = await response.text()
      console.error("Neynar send error:", response.status, neynarError)
    } else {
      neynarResult = await response.json()
    }

    // Also deliver to Base App users via the Base Dashboard API. Derive a valid
    // target_path: prefer an explicit one, else the path portion of targetUrl.
    let resolvedPath = targetPath as string | undefined
    if (!resolvedPath && typeof targetUrl === "string") {
      try {
        const u = new URL(targetUrl)
        resolvedPath = `${u.pathname}${u.search}` || "/"
      } catch {
        /* targetUrl wasn't absolute; leave undefined to open app root */
      }
    }

    let baseDashboardResult: any = null
    try {
      baseDashboardResult = await sendBaseDashboardNotifications({
        title,
        message: body,
        targetPath: resolvedPath,
      })
    } catch (dashErr) {
      console.error("[v0] Manual send -- Base Dashboard error:", dashErr)
    }

    // Succeed if either channel delivered.
    const success = !!neynarResult || (baseDashboardResult?.sent ?? 0) > 0
    return NextResponse.json(
      {
        success,
        neynar: neynarResult || { error: neynarError },
        baseDashboard: baseDashboardResult,
      },
      { status: success ? 200 : 502 },
    )
  } catch (error) {
    console.error("Send notification error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
