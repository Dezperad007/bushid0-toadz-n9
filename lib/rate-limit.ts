/**
 * Minimal fixed-window rate limiter kept in module memory.
 *
 * LIMITS OF THIS APPROACH: state lives per serverless/edge instance, so on
 * Vercel the effective limit is (limit x number of warm instances) and it
 * resets on cold start. It is a cheap first line against bursts/abuse from one
 * client, not a hard global quota. For a strict global limit, back this with a
 * shared store (e.g. Upstash Redis via the Vercel Marketplace).
 */
type Bucket = { count: number; resetAt: number }
const buckets = new Map<string, Bucket>()
const MAX_KEYS = 10_000

export type RateLimitResult = { ok: boolean; limit: number; remaining: number; resetAt: number }

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  let b = buckets.get(key)
  if (!b || b.resetAt <= now) {
    if (buckets.size >= MAX_KEYS) {
      for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k)
      if (buckets.size >= MAX_KEYS) buckets.clear()
    }
    b = { count: 0, resetAt: now + windowMs }
    buckets.set(key, b)
  }
  b.count++
  return { ok: b.count <= limit, limit, remaining: Math.max(0, limit - b.count), resetAt: b.resetAt }
}

export function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip") ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  )
}
