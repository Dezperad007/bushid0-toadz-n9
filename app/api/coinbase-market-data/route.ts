import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import {
  fetchEcosystemMarketData,
  type EcosystemMarketData,
  type EcosystemTokenKey,
  type TokenMarketData,
} from "@/lib/ecosystem-market-data"

/**
 * Ecosystem market data for the header stats.
 *
 * Only real, verifiable values are returned. Holder counts come from Moralis
 * (Basescan-equivalent, current non-zero balances) with Blockscout as a flagged
 * approximate fallback; price/market cap come from DexScreener/CoinGecko. When
 * a source is unavailable the field is null and the client renders a dash; we
 * never fill gaps with estimates or simulated numbers.
 */

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
)

const MARKET_CACHE_MS = 60_000
let marketCache: MarketResponse | null = null
let lastMarketFetch = 0

// Per-token holder change over 24h / 7d / 30d windows.
type HolderChange = { d1?: number; d7?: number; d30?: number }
type HolderChanges = Partial<Record<EcosystemTokenKey, HolderChange>>

const CHANGE_CACHE_MS = 600_000
let changeCache: HolderChanges | null = null
let lastChangeFetch = 0

const DAY_MS = 24 * 60 * 60 * 1000

// From a list of {age, count} snapshots, find the count closest to `targetMs` old
// (within `toleranceMs`) and return current - that count. If no snapshot fits the
// window yet, fall back to the OLDEST snapshot we have (the baseline) so the delta
// is visible immediately and grows as history accrues. Undefined only when there
// are no snapshots at all.
function deltaForWindow(
  current: number,
  snaps: Array<{ ageMs: number; count: number }>,
  targetMs: number,
  toleranceMs: number,
): number | undefined {
  let best: { count: number; diff: number } | null = null
  for (const s of snaps) {
    const diff = Math.abs(s.ageMs - targetMs)
    if (diff <= toleranceMs && (!best || diff < best.diff)) {
      best = { count: s.count, diff }
    }
  }
  if (best) return current - best.count

  let oldest: { ageMs: number; count: number } | null = null
  for (const s of snaps) {
    if (!oldest || s.ageMs > oldest.ageMs) oldest = s
  }
  return oldest ? current - oldest.count : undefined
}

// Record a snapshot of each token's holder count (throttled to ~12h) and compute
// the change over 24h, 7d, and 30d from stored history.
async function recordAndComputeHolderChanges(data: EcosystemMarketData): Promise<HolderChanges> {
  const now = Date.now()
  if (changeCache && now - lastChangeFetch < CHANGE_CACHE_MS) {
    return changeCache
  }

  const changes: HolderChanges = {}
  for (const token of Object.keys(data) as EcosystemTokenKey[]) {
    const count = data[token].holders
    // Blockscout and Moralis count holders differently, so mixing them in one
    // history would show a phantom jump the first time the source changes.
    if (count === null || !data[token].holdersAccurate) continue
    try {
      const { data: latest } = await supabaseAdmin
        .from("holder_snapshots")
        .select("recorded_at")
        .eq("token", token)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle()

      if (!latest || new Date(latest.recorded_at).getTime() < now - 12 * 60 * 60 * 1000) {
        await supabaseAdmin.from("holder_snapshots").insert({ token, holder_count: count })
      }

      const since = new Date(now - 35 * DAY_MS).toISOString()
      const { data: history } = await supabaseAdmin
        .from("holder_snapshots")
        .select("holder_count, recorded_at")
        .eq("token", token)
        .gte("recorded_at", since)
        .order("recorded_at", { ascending: true })

      const snaps = (history || []).map((h) => ({
        ageMs: now - new Date(h.recorded_at).getTime(),
        count: h.holder_count as number,
      }))

      changes[token] = {
        d1: deltaForWindow(count, snaps, 1 * DAY_MS, 12 * 60 * 60 * 1000),
        d7: deltaForWindow(count, snaps, 7 * DAY_MS, 2 * DAY_MS),
        d30: deltaForWindow(count, snaps, 30 * DAY_MS, 5 * DAY_MS),
      }
    } catch (e) {
      console.error(`[market-data] Holder change compute failed for ${token}:`, e)
    }
  }

  changeCache = changes
  lastChangeFetch = now
  return changes
}

/** Shape the client hook and header consume. */
type TokenResponse = Omit<TokenMarketData, "holdersChange24h" | "holdersChange7d" | "holdersChange30d"> & {
  holdersChange24h?: number
  holdersChange7d?: number
  holdersChange30d?: number
}

type MarketResponse = {
  success: boolean
  tobyData: TokenResponse
  taboshiData: TokenResponse
  patienceData: TokenResponse
  source: string
  lastRefresh: string
  cached?: boolean
}

/** Moralis reports holder change directly; our own snapshot history is the fallback. */
function withChanges(token: TokenMarketData, change?: HolderChange): TokenResponse {
  const { holdersChange24h, holdersChange7d, holdersChange30d, ...rest } = token
  return {
    ...rest,
    holdersChange24h: holdersChange24h ?? change?.d1,
    holdersChange7d: holdersChange7d ?? change?.d7,
    holdersChange30d: holdersChange30d ?? change?.d30,
  }
}

async function buildMarketResponse(): Promise<MarketResponse> {
  const data = await fetchEcosystemMarketData()
  const changes = await recordAndComputeHolderChanges(data)

  const sources = new Set<string>()
  for (const t of Object.values(data)) for (const s of t.sources) sources.add(s)

  return {
    success: true,
    tobyData: withChanges(data.toby, changes.toby),
    taboshiData: withChanges(data.taboshi, changes.taboshi),
    patienceData: withChanges(data.patience, changes.patience),
    source: sources.size > 0 ? [...sources].join("+") : "unavailable",
    lastRefresh: new Date().toISOString(),
  }
}

async function getMarketData(refresh: boolean): Promise<MarketResponse> {
  const now = Date.now()
  if (!refresh && marketCache && now - lastMarketFetch < MARKET_CACHE_MS) {
    return { ...marketCache, cached: true }
  }
  const fresh = await buildMarketResponse()
  // Only cache a response that has at least one real source; otherwise the next
  // request retries immediately instead of serving a minute of dashes.
  if (fresh.source !== "unavailable") {
    marketCache = fresh
    lastMarketFetch = now
  }
  return { ...fresh, cached: false }
}

export async function POST(request: NextRequest) {
  let refresh = false
  try {
    const __jb183 = await parseJsonBody(request)
    if (!__jb183.ok) return badJsonResponse()
    const body = __jb183.data
    refresh = Boolean(body?.refreshCache || body?.forceRefresh)
  } catch {
    // no body: treat as a normal cached read
  }

  try {
    return NextResponse.json(await getMarketData(refresh))
  } catch (error) {
    console.error("[market-data] error:", error)
    return NextResponse.json({ success: false, error: "Market data unavailable" }, { status: 502 })
  }
}

export async function GET(request: NextRequest) {
  const refresh = request.nextUrl.searchParams.get("refresh") === "true"
  try {
    return NextResponse.json(await getMarketData(refresh), {
      headers: { "Cache-Control": "public, max-age=60" },
    })
  } catch (error) {
    console.error("[market-data] error:", error)
    return NextResponse.json({ success: false, error: "Market data unavailable" }, { status: 502 })
  }
}
