import { NextResponse } from "next/server"
import { clientIp, rateLimit, sharedRateLimit } from "./rate-limit"

/**
 * Per-IP limits for public read/quote routes, shared across instances through
 * Supabase (public.rate_limit_hit) with the in-memory limiter as fallback.
 * Generous for normal use (typing in the Trade tab, a Toad Army sweep of a
 * few dozen tokens); tight enough to stop quota-burning scripts.
 */
export const ROUTE_LIMITS = {
  "swap-quote": { limit: 120, windowMs: 60_000 },
  "swap-build": { limit: 40, windowMs: 60_000 },
  "wallet-tokens": { limit: 60, windowMs: 60_000 },
  "tokens-search": { limit: 90, windowMs: 60_000 },
  "tokens-verify": { limit: 90, windowMs: 60_000 },
  "coinbase-rpc": { limit: 120, windowMs: 60_000 },
  "wallet-activity": { limit: 30, windowMs: 60_000 },
  "wallet-recipient": { limit: 60, windowMs: 60_000 },
  "wallet-logo": { limit: 240, windowMs: 60_000 },
  "resolve-identity": { limit: 30, windowMs: 60_000 },
  "get-profile": { limit: 30, windowMs: 60_000 },
  "auth-points-get": { limit: 60, windowMs: 60_000 },
  "game-stats": { limit: 40, windowMs: 60_000 },
} as const
export type RouteLimitName = keyof typeof ROUTE_LIMITS

/**
 * Returns a 429 response when the caller is over the limit, else null.
 * Requests with no client IP are in-process calls from our own routes (the
 * toad agent calls /api/wallet/tokens directly); on Vercel every external
 * request carries x-real-ip / x-forwarded-for, so those are never skipped.
 */
export async function limitRoute(req: Request, name: RouteLimitName): Promise<NextResponse | null> {
  const ip = clientIp(req.headers)
  if (ip === "unknown") return null
  const { limit, windowMs } = ROUTE_LIMITS[name]
  const key = `route:${name}:ip:${ip}`
  const res = (await sharedRateLimit(key, limit, windowMs)) ?? rateLimit(key, limit, windowMs)
  if (res.ok) return null
  const retryAfter = Math.max(1, Math.ceil((res.resetAt - Date.now()) / 1000))
  return NextResponse.json(
    { error: "rate_limited", message: "Too many requests. Give the pond a moment and try again.", retryAfter },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  )
}
