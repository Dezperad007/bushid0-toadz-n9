import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { NextResponse } from "next/server"

// The primary webhook is now handled by Neynar (webhookUrl in farcaster.json points to Neynar).
// Neynar manages all notification token storage and lifecycle events.
// This endpoint is kept as a fallback/logging endpoint if needed.
export async function POST(request: Request) {
  try {
    const __jb7 = await parseJsonBody(request)
    if (!__jb7.ok) return badJsonResponse()
    const body = __jb7.data

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Webhook error:", error)
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 })
  }
}

export async function GET() {
  return NextResponse.json({ status: "Webhook active -- Neynar manages notification tokens" })
}
