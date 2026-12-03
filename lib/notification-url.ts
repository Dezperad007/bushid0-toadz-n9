/**
 * Allowlist for Mini App notification-server URLs.
 *
 * A notification token arrives with the `url` the client says we should POST to
 * when we notify that user. That url is stored and later fetched server-side by
 * the daily cron, so it must never be an arbitrary host (blind SSRF, or a host
 * that never answers and stalls the whole cron).
 *
 * Hosts: every stored row (Dec 2026) points at api.farcaster.xyz, the host the
 * Farcaster Mini App docs give for notificationDetails.url. api.warpcast.com is
 * the same service's legacy hostname, and api.neynar.com is the Neynar relay
 * named in our manifest. Extra hosts can be added without a code change via
 * NOTIFICATION_URL_HOSTS (comma separated), e.g. if Base App ever hands out a
 * new notification host.
 */
export const DEFAULT_NOTIFICATION_HOSTS = ["api.farcaster.xyz", "api.warpcast.com", "api.neynar.com"] as const

export const NOTIFICATION_URL_MAX_LENGTH = 1024

/** Per-request timeout for POSTs to a notification server. */
export const NOTIFICATION_FETCH_TIMEOUT_MS = 5_000

export function allowedNotificationHosts(extra: string | undefined = process.env.NOTIFICATION_URL_HOSTS): Set<string> {
  const hosts = new Set<string>(DEFAULT_NOTIFICATION_HOSTS)
  for (const h of (extra || "").split(",")) {
    const v = h.trim().toLowerCase()
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(v)) hosts.add(v)
  }
  return hosts
}

/** True only for https URLs on an allowlisted host, default port, no credentials. */
export function isAllowedNotificationUrl(value: unknown, hosts: Set<string> = allowedNotificationHosts()): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length > NOTIFICATION_URL_MAX_LENGTH) return false
  let u: URL
  try {
    u = new URL(value)
  } catch {
    return false
  }
  if (u.protocol !== "https:") return false
  if (u.username || u.password) return false
  if (u.port && u.port !== "443") return false
  return hosts.has(u.hostname.toLowerCase())
}

/** Host of a URL for logging (never the path or query, which can carry ids). */
export function notificationUrlHost(value: unknown): string {
  try {
    return new URL(String(value)).hostname || "invalid"
  } catch {
    return "invalid"
  }
}

export const KNOWN_NOTIFICATION_APP_FIDS = new Set([9152, 309857])

export interface NotificationPayload {
  notificationId: string
  title: string
  body: string
  targetUrl: string
}

export interface BatchOutcome {
  successful: string[]
  invalid: string[]
  rateLimited: string[]
}

/**
 * Standard Mini App notification POST (up to 100 tokens sharing one url).
 * Re-validates the host at send time (rows saved before the allowlist are not
 * trusted), never follows redirects, and aborts after `timeoutMs`.
 */
export async function postNotificationBatch(
  url: string,
  tokens: string[],
  payload: NotificationPayload,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number; hosts?: Set<string> } = {},
): Promise<BatchOutcome> {
  if (!isAllowedNotificationUrl(url, opts.hosts)) {
    throw new Error(`Notification host not allowed: ${notificationUrlHost(url)}`)
  }
  const doFetch = opts.fetchImpl ?? fetch
  const timeoutMs = opts.timeoutMs ?? NOTIFICATION_FETCH_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await doFetch(url, {
      method: "POST",
      signal: controller.signal,
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        notificationId: payload.notificationId,
        title: payload.title.slice(0, 32),
        body: payload.body.slice(0, 128),
        targetUrl: payload.targetUrl,
        tokens,
      }),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => "")
      throw new Error(`Notification server ${res.status}: ${text.slice(0, 200)}`)
    }
    const json: any = await res.json().catch(() => ({}))
    const result = json?.result || json || {}
    return {
      successful: result.successfulTokens || [],
      invalid: result.invalidTokens || [],
      rateLimited: result.rateLimitedTokens || [],
    }
  } catch (err: any) {
    if (err?.name === "AbortError" || controller.signal.aborted) {
      throw new Error(`Notification server timeout after ${timeoutMs}ms (${notificationUrlHost(url)})`)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

export interface DeliverySummary {
  attempted: number
  successful: number
  invalid: number
  rateLimited: number
  skipped: number
  errors: string[]
  invalidTokens: string[]
}

/**
 * Sends to every (url -> tokens) group in batches of 100. Rows on a disallowed
 * host are skipped, and a failing or slow batch is recorded and never stops the
 * remaining batches.
 */
export async function deliverNotificationBatches(
  rows: { url: string | null; token: string | null }[],
  payload: NotificationPayload,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number; hosts?: Set<string> } = {},
): Promise<DeliverySummary> {
  const out: DeliverySummary = { attempted: 0, successful: 0, invalid: 0, rateLimited: 0, skipped: 0, errors: [], invalidTokens: [] }
  const byUrl = new Map<string, string[]>()
  for (const row of rows) {
    if (!row.url || !row.token) continue
    if (!isAllowedNotificationUrl(row.url, opts.hosts)) {
      out.skipped += 1
      continue
    }
    const list = byUrl.get(row.url) || []
    list.push(row.token)
    byUrl.set(row.url, list)
  }
  if (out.skipped > 0) out.errors.push(`skipped ${out.skipped} token(s) on disallowed notification hosts`)
  for (const [url, allTokens] of byUrl) {
    for (let i = 0; i < allTokens.length; i += 100) {
      const batch = allTokens.slice(i, i + 100)
      out.attempted += batch.length
      try {
        const r = await postNotificationBatch(url, batch, payload, opts)
        out.successful += r.successful.length
        out.invalid += r.invalid.length
        out.rateLimited += r.rateLimited.length
        out.invalidTokens.push(...r.invalid)
      } catch (err: any) {
        out.errors.push(err?.message || "unknown send error")
      }
    }
  }
  return out
}
