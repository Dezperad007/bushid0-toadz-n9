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

/**
 * Shared (cross-instance) limiter backed by public.rate_limit_hit() in Supabase.
 * Uses the service-role key over PostgREST (works in the Edge runtime).
 * Fails OPEN: any DB/network error or timeout returns null so the caller can
 * fall back to the in-memory limiter rather than blocking traffic.
 */
export async function sharedRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  timeoutMs = 800,
): Promise<RateLimitResult | null> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const svc = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !svc) return null
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${url}/rest/v1/rpc/rate_limit_hit`, {
      method: "POST",
      headers: { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_key: key, p_limit: limit, p_window_ms: windowMs }),
      signal: ctrl.signal,
      cache: "no-store",
    })
    if (!res.ok) return null
    const rows = (await res.json()) as Array<{ allowed: boolean; hits: number; reset_at: string }>
    const row = Array.isArray(rows) ? rows[0] : null
    if (!row) return null
    return {
      ok: !!row.allowed,
      limit,
      remaining: Math.max(0, limit - row.hits),
      resetAt: new Date(row.reset_at).getTime(),
    }
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}
