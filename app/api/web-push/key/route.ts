import { NextResponse } from "next/server"
import { vapidPublicKey } from "@/lib/web-push-server"

export const dynamic = "force-dynamic"

/** The VAPID PUBLIC key (safe to expose; browsers need it to subscribe). */
export async function GET() {
  const key = vapidPublicKey()
  if (!key) return NextResponse.json({ error: "Push is not configured" }, { status: 503 })
  return NextResponse.json({ publicKey: key }, { headers: { "Cache-Control": "public, max-age=3600" } })
}
