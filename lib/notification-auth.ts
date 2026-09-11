import { NextResponse } from "next/server"

/**
 * Every endpoint that can push a notification to users must pass this check.
 *
 * Two callers are allowed:
 *  - Vercel Cron. Vercel adds the `x-vercel-cron: 1` header to scheduled invocations,
 *    and that header cannot be spoofed by outside requests, so the daily job works
 *    with no extra configuration.
 *  - A manual sender presenting `Authorization: Bearer <CRON_SECRET>`. This is
 *    optional; if CRON_SECRET is not set, manual sends are simply unavailable.
 *
 * Anything else (crawlers, deployment checks, someone opening the URL) is rejected,
 * which is what stops stray notifications going out on every publish.
 */
export function authorizeNotificationSender(request: Request): NextResponse | null {
  if (request.headers.get("x-vercel-cron") === "1") return null

  const secret = process.env.CRON_SECRET
  const header = request.headers.get("authorization") ?? ""
  const presented = header.startsWith("Bearer ") ? header.slice(7) : ""
  if (secret && presented && timingSafeEqual(presented, secret)) return null

  return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
