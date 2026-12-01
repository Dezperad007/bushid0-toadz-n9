/**
 * Neynar mini app notifications: publish + read back real delivery counts.
 *
 * POST /v2/farcaster/frame/notifications answers in one of two shapes:
 *  - 200 (synchronous): { campaign_id, success_count, failure_count, not_attempted_count, retryable_fids? }
 *  - 202 (queued, used for broadcasts above 100 tokens): { campaign_id, status: "queued" }
 * A queued reply carries no counts. Reading success_count from it used to log
 * "delivered=0" even though the campaign went out. Real counts come from
 * GET /v2/farcaster/frame/notifications?campaign_id=<id> (campaign stats).
 *
 * No imports on purpose: tests load this file directly with Node type stripping.
 */

export const NEYNAR_NOTIFICATIONS_URL = "https://api.neynar.com/v2/farcaster/frame/notifications"

export type NeynarCampaignStatus = "queued" | "running" | "completed" | "failed" | "canceled"

export interface NeynarDeliveryCounts {
  /** Neynar campaign id (present on both the 200 and the 202 reply). */
  campaignId?: string
  /** "completed" for a synchronous send; queued/running/... for an async campaign. */
  status?: NeynarCampaignStatus | string
  /** True when Neynar queued the campaign and counts must be read from campaign stats. */
  queued: boolean
  /** Notification tokens Neynar intended to reach (campaign stats only). */
  intended?: number
  delivered?: number
  failed?: number
  /** Tokens Neynar reported as invalid (user removed the app / turned notifications off). */
  invalid?: number
  notAttempted?: number
}

function num(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN
  return Number.isFinite(n) ? n : undefined
}

/** Parse the publish reply. Never invents zeros for counts the reply does not carry. */
export function parseNeynarPublishResponse(httpStatus: number, json: any): NeynarDeliveryCounts {
  const body = json && typeof json === "object" ? json : {}
  const campaignId = typeof body.campaign_id === "string" ? body.campaign_id : undefined

  // Legacy shape: per-fid delivery list.
  if (Array.isArray(body.notification_deliveries)) {
    const list = body.notification_deliveries as Array<{ status?: string }>
    return {
      campaignId,
      status: "completed",
      queued: false,
      delivered: list.filter((d) => d?.status === "success").length,
      failed: list.filter((d) => d?.status !== "success").length,
    }
  }

  const delivered = num(body.success_count)
  const queued = httpStatus === 202 || (delivered === undefined && (body.status !== undefined || campaignId !== undefined))
  if (queued) {
    return { campaignId, status: typeof body.status === "string" ? body.status : "queued", queued: true }
  }
  return {
    campaignId,
    status: "completed",
    queued: false,
    delivered,
    failed: num(body.failure_count),
    notAttempted: num(body.not_attempted_count),
  }
}

/** Parse one entry of GET .../notifications (campaign stats). */
export function parseNeynarCampaign(campaign: any): NeynarDeliveryCounts | null {
  if (!campaign || typeof campaign !== "object") return null
  const stats = campaign.stats && typeof campaign.stats === "object" ? campaign.stats : {}
  const deliveryErrors = stats.error_breakdown?.deliveryErrors ?? {}
  const httpErrors = stats.error_breakdown?.httpErrors ?? {}
  const sumValues = (o: any) =>
    o && typeof o === "object" ? Object.values(o).reduce<number>((s, v) => s + (num(v) ?? 0), 0) : 0
  const invalid = num(deliveryErrors.invalidToken) ?? 0
  const status = typeof campaign.status === "string" ? campaign.status : undefined
  return {
    campaignId: typeof campaign.id === "string" ? campaign.id : undefined,
    status,
    queued: status === "queued" || status === "running",
    intended: num(stats.intended_recipient_notification_token_count),
    delivered: num(stats.successful_sends),
    failed: sumValues(deliveryErrors) + sumValues(httpErrors),
    invalid,
  }
}

type FetchLike = (input: string, init?: any) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>

export interface NeynarPublishResult extends NeynarDeliveryCounts {
  ok: boolean
  error?: string
}

export async function publishNeynarNotification(
  apiKey: string | undefined,
  payload: { target_fids: number[]; notification: Record<string, unknown> },
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<NeynarPublishResult> {
  if (!apiKey) return { ok: false, queued: false, error: "NEYNAR_API_KEY not set" }
  const response = await fetchImpl(NEYNAR_NOTIFICATIONS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify(payload),
  })
  const text = await response.text()
  if (!response.ok) {
    return { ok: false, queued: false, error: `Neynar ${response.status}: ${text.slice(0, 200)}` }
  }
  let json: any = {}
  try {
    json = JSON.parse(text)
  } catch {
    // A queued reply without a JSON body is still an accepted send.
  }
  return { ok: true, ...parseNeynarPublishResponse(response.status, json) }
}

/** Read one campaign's stats. Returns null when unavailable (never throws). */
export async function fetchNeynarCampaignStats(
  apiKey: string | undefined,
  campaignId: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<NeynarDeliveryCounts | null> {
  if (!apiKey || !campaignId) return null
  try {
    const res = await fetchImpl(`${NEYNAR_NOTIFICATIONS_URL}?campaign_id=${encodeURIComponent(campaignId)}&limit=1`, {
      headers: { "x-api-key": apiKey },
    })
    if (!res.ok) return null
    const json = JSON.parse(await res.text())
    const list = Array.isArray(json?.notification_campaigns) ? json.notification_campaigns : []
    const match = list.find((c: any) => c?.id === campaignId) ?? (list.length === 1 ? list[0] : null)
    return parseNeynarCampaign(match)
  } catch {
    return null
  }
}

/**
 * Poll campaign stats until the campaign leaves queued/running or the deadline
 * passes (Date.now() ms). Returns the last stats seen, or null.
 */
export async function pollNeynarCampaignStats(
  apiKey: string | undefined,
  campaignId: string,
  deadlineMs: number,
  opts: { intervalMs?: number; fetchImpl?: FetchLike; now?: () => number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<NeynarDeliveryCounts | null> {
  const now = opts.now ?? Date.now
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const interval = opts.intervalMs ?? 2000
  let last: NeynarDeliveryCounts | null = null
  while (true) {
    const stats = await fetchNeynarCampaignStats(apiKey, campaignId, opts.fetchImpl)
    if (stats) last = stats
    if (stats && !stats.queued) return stats
    if (now() + interval > deadlineMs) return last
    await sleep(interval)
  }
}

/** Merge campaign stats into a publish result (stats win for counts and status). */
export function mergeNeynarStats<T extends NeynarDeliveryCounts>(base: T, stats: NeynarDeliveryCounts | null): T {
  if (!stats) return base
  return {
    ...base,
    status: stats.status ?? base.status,
    queued: stats.queued,
    intended: stats.intended ?? base.intended,
    delivered: stats.delivered ?? base.delivered,
    failed: stats.failed ?? base.failed,
    invalid: stats.invalid ?? base.invalid,
  }
}

/** One-line summary for runtime logs. Unknown counts print as "?" instead of a misleading 0. */
export function formatNeynarSummary(n: Partial<NeynarPublishResult>): string {
  const v = (x: number | undefined) => (typeof x === "number" ? String(x) : "?")
  return [
    `ok=${!!n.ok}`,
    n.campaignId ? `campaign=${n.campaignId}` : null,
    n.status ? `status=${n.status}` : null,
    `intended=${v(n.intended)}`,
    `delivered=${v(n.delivered)}`,
    `failed=${v(n.failed)}`,
    typeof n.invalid === "number" ? `invalidTokens=${n.invalid}` : null,
    n.error ? `error=${n.error}` : null,
  ]
    .filter(Boolean)
    .join(" ")
}
