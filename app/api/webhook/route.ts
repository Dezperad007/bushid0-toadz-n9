import { NextResponse } from "next/server"

// The primary webhook is now handled by Neynar (webhookUrl in farcaster.json points to Neynar).
// Neynar manages all notification token storage and lifecycle events.
// This endpoint is kept as a fallback/logging endpoint if needed.
export async function POST(request: Request) {
  try {
    const body = await request.json()
    console.log("Webhook event received (fallback):", JSON.stringify(body).slice(0, 200))

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Webhook error:", error)
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 })
  }
}

export async function GET() {
  return NextResponse.json({ status: "Webhook active -- Neynar manages notification tokens" })
}
