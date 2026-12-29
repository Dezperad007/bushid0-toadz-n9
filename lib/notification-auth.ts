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
 *  2. Nothing else. If CRON_SECRET is not configured every request is rejected
 *     (fail closed); the x-vercel-cron-schedule header is forgeable.
 */
export function authorizeNotificationSender(request: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET
  const header = request.headers.get("authorization") ?? ""
  const presented = header.startsWith("Bearer ") ? header.slice(7) : ""

  if (secret) {
    if (presented && timingSafeEqual(presented, secret)) return null
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  // Fail closed: without CRON_SECRET nothing is authorized (the
  // x-vercel-cron-schedule header is forgeable and is no longer trusted).
  console.error("[notifications] CRON_SECRET is not set; refusing request.")
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
}

/** Cycle one-off trigger: CRON_SECRET or CYCLE_TRIGGER_SECRET bearer. Fail closed. */
export function authorizeCycleTrigger(request: Request): NextResponse | null {
  const header = request.headers.get("authorization") ?? ""
  const presented = header.startsWith("Bearer ") ? header.slice(7) : ""
  const secrets = [process.env.CRON_SECRET, process.env.CYCLE_TRIGGER_SECRET].filter(
    (value): value is string => Boolean(value),
  )
  if (!secrets.length) {
    console.error("[notifications] CRON_SECRET and CYCLE_TRIGGER_SECRET are unset; refusing cycle trigger.")
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (presented && secrets.some((secret) => timingSafeEqual(presented, secret))) return null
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
