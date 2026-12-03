import { NextResponse, type NextRequest } from "next/server"
import { clientIp, rateLimit, sharedRateLimitDetailed } from "@/lib/rate-limit"
import { FAIL_CLOSED_TIMEOUT_MS, shouldFailClosed } from "@/lib/rate-limit-policy"

/** Origins allowed to call the API cross-origin (same-origin calls send no/own Origin). */
const PROD_ORIGIN = "https://bushidotoadz.world"
/** Other domains that still serve the app. */
const SECONDARY_ORIGINS = ["https://www.bushidotoadz.world", "https://toadtracker.vercel.app", "https://bushid0toadtracker.vercel.app"]
function allowedOrigins(): Set<string> {
  const set = new Set<string>([PROD_ORIGIN, ...SECONDARY_ORIGINS])
  const base = process.env.NEXT_PUBLIC_BASE_URL
  if (base) set.add(base.replace(/\/$/, ""))
  for (const o of (process.env.ALLOWED_ORIGINS || "").split(",")) if (o.trim()) set.add(o.trim().replace(/\/$/, ""))
  if (process.env.VERCEL_URL) set.add(`https://${process.env.VERCEL_URL}`)
  if (process.env.NODE_ENV !== "production") set.add("http://localhost:3000")
  return set
}

/** Per-IP limits, requests per minute. First matching prefix wins. */
const LIMITS: Array<[prefix: string, perMinute: number]> = [
  ["/api/auth/siwe", 10],
  ["/api/auth/claim", 10],
  ["/api/claim-loot", 10],
  ["/api/share-claim", 10],
  ["/api/upload-pfp", 5],
  ["/api/save-notification-token", 10],
  ["/api/send-notification", 10],
  ["/api/notification-status", 30],
  ["/api/toad-agent", 20],
  ["/api/web-push/test", 3],
  ["/api/web-push", 10],
  ["/api/", 120],
]
/** Server-to-server endpoints (Vercel cron, Farcaster webhooks) are not IP-limited. */
const EXEMPT = ["/api/daily-notifications", "/api/weekly-reset", "/api/webhook"]

function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Wallet-Session, X-Vault-Owner",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  }
}

/** Legacy hosts that 308 to the canonical domain (pages only; API, manifest and assets keep serving). */
const LEGACY_HOSTS = new Set(["toadtracker.vercel.app", "bushid0toadtracker.vercel.app"])
const STATIC_FILE = /\.[a-z0-9]{2,5}$/i

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  if (!pathname.startsWith("/api/")) {
    const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "")
      .split(",")[0].trim().toLowerCase().replace(/:\d+$/, "")
    if (LEGACY_HOSTS.has(host) && !pathname.startsWith("/.well-known/") && !STATIC_FILE.test(pathname)) {
      return NextResponse.redirect(`${PROD_ORIGIN}${pathname}${search}`, 308)
    }
    return NextResponse.next()
  }

  const origin = request.headers.get("origin")
  const selfOrigin = request.nextUrl.origin
  const originAllowed = !origin || origin === selfOrigin || allowedOrigins().has(origin)

  if (request.method === "OPTIONS") {
    if (!origin || !originAllowed) return new NextResponse(null, { status: 403 })
    return new NextResponse(null, { status: 204, headers: corsHeaders(origin) })
  }

  // Browsers attach Origin to cross-site non-GET requests; reject foreign ones.
  if (origin && !originAllowed && request.method !== "GET" && request.method !== "HEAD") {
    return NextResponse.json({ error: "Origin not allowed" }, { status: 403 })
  }

  if (!EXEMPT.some((p) => pathname.startsWith(p))) {
    const [prefix, perMinute] = LIMITS.find(([p]) => pathname.startsWith(p))!
    const key = `${prefix}|${clientIp(request.headers)}`
    // Cheap per-instance check first; then the shared Supabase-backed limit.
    // Fails open, except on sensitive state-changing routes (lib/rate-limit-policy.ts),
    // which refuse with 503 when the configured shared store is unreachable.
    let r = rateLimit(key, perMinute, 60_000)
    if (r.ok) {
      const strict = shouldFailClosed(pathname, request.method)
      const shared = await sharedRateLimitDetailed(key, perMinute, 60_000, strict ? FAIL_CLOSED_TIMEOUT_MS : 800)
      if (shared.kind === "result") r = shared.result
      else if (shared.kind === "unavailable" && strict) {
        return NextResponse.json(
          { error: "Temporarily unavailable. Please try again in a moment." },
          { status: 503, headers: { "Retry-After": "5" } },
        )
      }
    }
    if (!r.ok) {
      return NextResponse.json(
        { error: "Too many requests" },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil((r.resetAt - Date.now()) / 1000)),
            "X-RateLimit-Limit": String(r.limit),
            "X-RateLimit-Remaining": "0",
          },
        },
      )
    }
  }

  const res = NextResponse.next()
  if (origin && originAllowed && origin !== selfOrigin) {
    for (const [k, v] of Object.entries(corsHeaders(origin))) res.headers.set(k, v)
  }
  return res
}

export const config = { matcher: ["/api/:path*", "/((?!_next/|\\.well-known/|favicon\\.ico).*)"] }
