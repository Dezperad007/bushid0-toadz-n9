import { list, put } from "@vercel/blob"

/**
 * A tiny append-only log of daily notification runs, stored as one JSON file in
 * Vercel Blob. It answers two questions runtime logs cannot (they expire within
 * hours): "did the cron fire today?" and "what did each channel report?".
 * It also lets the job refuse to double-send on the same UTC day.
 */

export interface NotificationRun {
  dayKey: string
  ranAt: string
  trigger: "cron" | "manual"
  messageIndex: number
  title: string
  /**
   * Farcaster via Neynar. Large broadcasts are queued (202 + campaignId) and carry no
   * counts in the reply; delivered/failed then come from Neynar campaign stats and stay
   * undefined (not 0) until known. Runs logged before Dec 2026 lack campaignId.
   */
  neynar: {
    ok: boolean
    campaignId?: string
    status?: string
    queued?: boolean
    intended?: number
    delivered?: number
    failed?: number
    invalid?: number
    error?: string
  }
  baseTokens: { attempted: number; successful: number; error?: string }
  /** Standard Web Push (PWA / browser). Optional: runs logged before it existed have none. */
  webPush?: { audience: number; sent: number; failed: number; removed: number; skipped?: number; error?: string }
  telegram?: { ok: boolean; messageId?: number; method?: string; skipped?: string; error?: string }
}

const LOG_PATH = "notifications/daily-runs.json"
const MAX_RUNS = 90

async function readLog(): Promise<NotificationRun[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return []
  try {
    const { blobs } = await list({ prefix: LOG_PATH, limit: 1 })
    const blob = blobs.find((b) => b.pathname === LOG_PATH)
    if (!blob) return []
    const res = await fetch(`${blob.url}?t=${Date.now()}`, { cache: "no-store" })
    if (!res.ok) return []
    const json = await res.json()
    return Array.isArray(json) ? json : []
  } catch {
    return []
  }
}

export async function getRecentRuns(limit = 14): Promise<NotificationRun[]> {
  const runs = await readLog()
  return runs.slice(-limit).reverse()
}

export async function hasRunToday(dayKey: string): Promise<boolean> {
  const runs = await readLog()
  return runs.some((r) => r.dayKey === dayKey && (r.neynar.ok || r.baseTokens.successful > 0))
}

export async function appendRun(run: NotificationRun): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return
  try {
    const runs = await readLog()
    runs.push(run)
    await put(LOG_PATH, JSON.stringify(runs.slice(-MAX_RUNS)), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 0,
    })
  } catch (err) {
    console.error("[notifications] failed to persist run log:", err)
  }
}

export function utcDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10)
}
