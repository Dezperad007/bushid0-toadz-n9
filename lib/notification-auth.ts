import { NextResponse } from "next/server"

/**
 * Every endpoint that can push a notification to users must pass this check.
 *
 * Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` automatically when the env
 * var is set, so the scheduled daily job needs no extra wiring. Manual sends (the
 * /notifications admin page, curl) must supply the same header.
 *
 * Fails closed: with no CRON_SECRET configured nothing can send, which is what stops
 * crawlers and deployment checks from broadcasting on every publish.
 */
export function authorizeNotificationSender(request: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    console.error("[v0] CRON_SECRET is not set; refusing to send notifications")
    return NextResponse.json(
      { error: "Notifications disabled: CRON_SECRET is not configured" },
      { status: 503 },
    )
  }

  const header = request.headers.get("authorization") ?? ""
  const presented = header.startsWith("Bearer ") ? header.slice(7) : ""
  if (!presented || !timingSafeEqual(presented, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  return null
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
