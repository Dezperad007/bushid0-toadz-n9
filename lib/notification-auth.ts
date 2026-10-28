import { NextResponse } from "next/server"

/**
 * Every endpoint that can push a notification to users must pass this check.
 *
 * What Vercel Cron actually sends (per vercel.com/docs/cron-jobs/manage-cron-jobs):
 *  - `Authorization: Bearer <CRON_SECRET>` when the CRON_SECRET env var is set.
 *    This is the only unforgeable signal and the recommended setup.
 *  - `x-vercel-cron-schedule: <cron expression>` on every invocation.
 *
 * Vercel does NOT send an `x-vercel-cron: 1` header. An earlier version of this
 * gate required it, which meant every scheduled run was rejected with 401.
 *
 * Accepted callers, in order:
 *  1. Anyone presenting the correct CRON_SECRET (Vercel Cron or a manual test send).
 *  2. If CRON_SECRET is not configured: a request carrying `x-vercel-cron-schedule`.
 *     This header can be forged by an outside caller, so the daily job also refuses
 *     to send twice in the same UTC day and uses a per-day Neynar UUID; the worst an
 *     attacker can do is trigger today's message a few hours early. Set CRON_SECRET
 *     to close that gap.
 */
export function authorizeNotificationSender(request: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET
  const header = request.headers.get("authorization") ?? ""
  const presented = header.startsWith("Bearer ") ? header.slice(7) : ""

  if (secret) {
    if (presented && timingSafeEqual(presented, secret)) return null
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  if (isVercelCronRequest(request)) {
    console.warn("[notifications] CRON_SECRET is not set; trusting x-vercel-cron-schedule header. Set CRON_SECRET to lock this down.")
    return null
  }

  return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
}

export function isVercelCronRequest(request: Request): boolean {
  return Boolean(request.headers.get("x-vercel-cron-schedule"))
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
