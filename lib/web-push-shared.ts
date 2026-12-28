/**
 * Web Push helpers shared by the API routes, the daily cron and tests.
 * Pure functions only (no Node, DOM or Supabase imports).
 */

export type PushSubscriptionInput = { endpoint: string; p256dh: string; auth: string }

/** Canonical production hosts that may register Web Push. Preview `*.vercel.app` hosts never qualify. */
export const PUSH_PRODUCTION_HOSTS = ["bushidotoadz.world", "www.bushidotoadz.world"] as const

export type PushHostOptions = {
  allowLocalhost?: boolean
  /** Extra canonical host from env (NEXT_PUBLIC_BASE_URL / NEXT_PUBLIC_SITE_URL). Ignored when it is a preview host. */
  extraHost?: string | null
}

/** Lowercase hostname with port and trailing dot stripped. */
export function normalizePushHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, "").replace(/:\d+$/, "")
}

/** True for Vercel preview / deployment hosts (`*.vercel.app`). */
export function isPreviewPushHost(host: string): boolean {
  const h = normalizePushHost(host)
  return h === "vercel.app" || h.endsWith(".vercel.app")
}

function hostnameFromEnvUrl(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw.startsWith("http") ? raw : `https://${raw}`)
    const host = normalizePushHost(u.hostname)
    if (!host || isPreviewPushHost(host) || host === "localhost" || host === "127.0.0.1") return null
    return host
  } catch {
    return null
  }
}

/** Canonical extra host from env, never a preview URL. */
export function envCanonicalPushHost(
  base = process.env.NEXT_PUBLIC_BASE_URL,
  site = process.env.NEXT_PUBLIC_SITE_URL,
): string | null {
  return hostnameFromEnvUrl(base) || hostnameFromEnvUrl(site)
}

export function allowedPushHosts(opts: PushHostOptions = {}): Set<string> {
  const hosts = new Set<string>(PUSH_PRODUCTION_HOSTS)
  const extra = opts.extraHost === undefined ? envCanonicalPushHost() : opts.extraHost
  if (extra) {
    const h = normalizePushHost(extra)
    if (h && !isPreviewPushHost(h) && h !== "localhost" && h !== "127.0.0.1") hosts.add(h)
  }
  if (opts.allowLocalhost) {
    hosts.add("localhost")
    hosts.add("127.0.0.1")
  }
  return hosts
}

/** Production hosts (and localhost only when explicitly allowed for local `next dev`). */
export function isAllowedPushHost(host: string, opts: PushHostOptions = {}): boolean {
  const h = normalizePushHost(host)
  if (!h || isPreviewPushHost(h)) return false
  return allowedPushHosts(opts).has(h)
}

/** Hostname from an Origin, Referer, Host header, or origin URL. */
export function hostnameFromOriginish(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const v = value.trim()
  if (!v) return null
  try {
    if (v.includes("://")) return normalizePushHost(new URL(v).hostname)
    const host = v.split(",")[0].trim().split("/")[0]
    return host ? normalizePushHost(host) : null
  } catch {
    return null
  }
}

/** Stored origin is a preview host (`https://….vercel.app`). Empty/legacy rows are not preview. */
export function isPreviewPushOrigin(origin: unknown): boolean {
  const host = typeof origin === "string" ? hostnameFromOriginish(origin) : null
  return !!host && isPreviewPushHost(host)
}

export type PushSubscribeOriginInput = {
  originHeader?: string | null
  referer?: string | null
  host?: string | null
  forwardedHost?: string | null
  bodyOrigin?: unknown
  allowLocalhost?: boolean
  extraHost?: string | null
}

/**
 * Resolve the subscribing origin for `/api/web-push/subscribe`.
 * Any preview host on Origin, Referer, Host, or body.origin is rejected so a
 * preview page cannot write a production row by forging a production Origin.
 */
export function resolvePushSubscribeOrigin(
  input: PushSubscribeOriginInput,
): { ok: true; origin: string; host: string } | { ok: false; error: string } {
  const opts: PushHostOptions = { allowLocalhost: input.allowLocalhost, extraHost: input.extraHost }
  const candidates: Array<string | null> = [
    hostnameFromOriginish(input.originHeader),
    hostnameFromOriginish(input.referer),
    hostnameFromOriginish(input.forwardedHost),
    hostnameFromOriginish(input.host),
    typeof input.bodyOrigin === "string" ? hostnameFromOriginish(input.bodyOrigin) : null,
  ]
  const hosts = candidates.filter((h): h is string => !!h)
  if (!hosts.length) return { ok: false, error: "Missing origin" }
  if (hosts.some((h) => isPreviewPushHost(h) || !isAllowedPushHost(h, opts))) {
    return { ok: false, error: "Push is only available on the production site" }
  }
  const chosen =
    hostnameFromOriginish(input.originHeader) ||
    hostnameFromOriginish(input.referer) ||
    hostnameFromOriginish(input.forwardedHost) ||
    hostnameFromOriginish(input.host) ||
    (typeof input.bodyOrigin === "string" ? hostnameFromOriginish(input.bodyOrigin) : null)
  if (!chosen || !isAllowedPushHost(chosen, opts)) {
    return { ok: false, error: "Push is only available on the production site" }
  }
  const proto = chosen === "localhost" || chosen === "127.0.0.1" ? "http" : "https"
  return { ok: true, origin: `${proto}://${chosen}`, host: chosen }
}

/** PostgREST / Postgres error when `origin` has not been migrated yet. */
export function isMissingOriginColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  const code = error.code || ""
  const msg = (error.message || "").toLowerCase()
  if ((code === "PGRST204" || code === "42703") && msg.includes("origin")) return true
  return msg.includes("origin") && (msg.includes("column") || msg.includes("schema cache"))
}

/** Push services run by the browser vendors. Anything else is rejected (no SSRF via endpoint). */
const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com", // Chrome, Edge (Chromium), Android, ChromeOS, Opera, Brave
  "push.services.mozilla.com", // Firefox
  "notify.windows.com", // legacy Edge / Windows
  "push.apple.com", // Safari on macOS and iOS/iPadOS home-screen apps
]

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/

export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1024) return false
  let u: URL
  try {
    u = new URL(endpoint)
  } catch {
    return false
  }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false
  const host = u.hostname.toLowerCase()
  return PUSH_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))
}

/** Validate a browser PushSubscription JSON ({ endpoint, keys: { p256dh, auth } }). */
export function parsePushSubscription(
  raw: unknown,
): { ok: true; value: PushSubscriptionInput } | { ok: false; error: string } {
  const sub = raw as any
  if (!sub || typeof sub !== "object") return { ok: false, error: "Missing subscription" }
  if (!isAllowedPushEndpoint(sub.endpoint)) return { ok: false, error: "Unsupported push endpoint" }
  const p256dh = sub.keys?.p256dh
  const auth = sub.keys?.auth
  // p256dh: 65-byte uncompressed P-256 point (87-88 chars); auth: 16 bytes (22-24 chars).
  if (typeof p256dh !== "string" || p256dh.length < 80 || p256dh.length > 100 || !B64URL.test(p256dh)) {
    return { ok: false, error: "Invalid p256dh key" }
  }
  if (typeof auth !== "string" || auth.length < 16 || auth.length > 32 || !B64URL.test(auth)) {
    return { ok: false, error: "Invalid auth key" }
  }
  return { ok: true, value: { endpoint: sub.endpoint, p256dh, auth } }
}

/** Coarse platform label for stats; never used for decisions. */
export function platformFromUserAgent(ua: string | null | undefined): string {
  const s = (ua || "").toLowerCase()
  if (/iphone|ipad|ipod/.test(s)) return "ios"
  if (s.includes("android")) return "android"
  if (s.includes("cros")) return "chromeos"
  if (s.includes("windows")) return "windows"
  if (s.includes("mac os x") || s.includes("macintosh")) return "mac"
  if (s.includes("linux")) return "linux"
  return "other"
}

/** Where a notification tap may land: only our own origins; anything else falls back to home. */
export function safeNotificationUrl(url: unknown, base = "https://bushidotoadz.world"): string {
  try {
    const u = new URL(typeof url === "string" ? url : "/", base)
    const allowed = new URL(base)
    if (u.origin !== allowed.origin) return `${allowed.origin}/`
    return u.toString()
  } catch {
    return `${base.replace(/\/$/, "")}/`
  }
}

export type WebPushPayload = { title: string; body: string; url: string; tag: string }

export function buildPushPayload(p: WebPushPayload): string {
  return JSON.stringify({
    title: p.title,
    body: p.body,
    url: p.url,
    tag: p.tag,
    icon: "/icon-192.png",
    badge: "/icon-96.png",
  })
}

/** 404/410 from a push service mean the subscription is gone for good. */
export function isGoneStatus(status: number | undefined): boolean {
  return status === 404 || status === 410
}

/** Run `fn` over `items` with at most `limit` in flight, stopping new work after `deadline` (epoch ms). */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  deadline: number,
  fn: (item: T) => Promise<R>,
): Promise<{ results: R[]; skipped: number }> {
  const results: R[] = []
  let next = 0
  let skipped = 0
  async function worker() {
    while (next < items.length) {
      if (Date.now() >= deadline) {
        skipped += items.length - next
        next = items.length
        return
      }
      const item = items[next++]
      results.push(await fn(item))
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
  return { results, skipped }
}

/** Client-side decision for the one-time opt-in card (pure so it can be tested). */
export function shouldShowPushPrompt(s: {
  supported: boolean
  inMiniApp: boolean
  permission: "default" | "granted" | "denied"
  dismissed: boolean
  iosNeedsInstall: boolean
}): boolean {
  return s.supported && !s.inMiniApp && !s.iosNeedsInstall && s.permission === "default" && !s.dismissed
}
