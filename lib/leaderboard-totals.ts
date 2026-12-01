/**
 * Board-wide totals for the leaderboard header: total Drips (claims) and games played
 * across every profile, not just the visible page.
 *
 * Drips come from user_profiles.claimed_tokens. Despite the name it is a claim COUNT:
 * the claim route adds 1 after every confirmed payout (app/api/auth/claim/route.ts), and
 * it also covers older claims made before token_claims logging existed. The same column
 * drives each card's dripCount, so the cards always add up to the total. Read-only.
 * No imports: tests load this file directly.
 */

export interface LeaderboardTotals {
  drips: number
  gamesPlayed: number
}

type Row = { claimed_tokens?: number | null; games_played?: number | null }
type PageResult = { data: Row[] | null; error: unknown; count?: number | null }
/** The slice of the Supabase client this needs (keeps the helper testable). */
export interface TotalsClient {
  from(table: string): { select(cols: string, opts?: { count?: "exact" }): { range(from: number, to: number): PromiseLike<PageResult> } }
}

export const TOTALS_PAGE_SIZE = 1000
export const TOTALS_CACHE_MS = 60_000
const MAX_PAGES = 200

export function sumTotals(rows: Row[]): LeaderboardTotals {
  let drips = 0
  let gamesPlayed = 0
  for (const r of rows) {
    drips += Math.max(0, Number(r.claimed_tokens) || 0)
    gamesPlayed += Math.max(0, Number(r.games_played) || 0)
  }
  return { drips, gamesPlayed }
}

let cache: { at: number; totals: LeaderboardTotals } | null = null

export function resetLeaderboardTotalsCache() {
  cache = null
}

/**
 * Sums every user_profiles row in pages of 1000: the first page also returns the row
 * count, then the remaining pages load in parallel. Cached per warm instance for 60s.
 */
export async function getLeaderboardTotals(
  client: TotalsClient,
  now: () => number = Date.now,
): Promise<LeaderboardTotals | undefined> {
  if (cache && now() - cache.at < TOTALS_CACHE_MS) return cache.totals
  const total: LeaderboardTotals = { drips: 0, gamesPlayed: 0 }
  try {
    const fetchPage = async (page: number, withCount = false) => {
      const from = page * TOTALS_PAGE_SIZE
      const { data, error, count } = await client
        .from("user_profiles")
        .select("claimed_tokens, games_played", withCount ? { count: "exact" } : undefined)
        .range(from, from + TOTALS_PAGE_SIZE - 1)
      if (error) throw error
      return { rows: data || [], count: count ?? null }
    }
    const add = (rows: Row[]) => {
      const part = sumTotals(rows)
      total.drips += part.drips
      total.gamesPlayed += part.gamesPlayed
    }
    const first = await fetchPage(0, true)
    add(first.rows)
    if (first.rows.length === TOTALS_PAGE_SIZE) {
      const knownPages = first.count != null ? Math.ceil(first.count / TOTALS_PAGE_SIZE) : null
      if (knownPages != null) {
        const pages = Array.from({ length: Math.min(knownPages, MAX_PAGES) - 1 }, (_, i) => i + 1)
        for (const r of await Promise.all(pages.map((p) => fetchPage(p)))) add(r.rows)
      } else {
        // No count returned: fall back to walking pages until a short one.
        for (let page = 1; page < MAX_PAGES; page++) {
          const r = await fetchPage(page)
          add(r.rows)
          if (r.rows.length < TOTALS_PAGE_SIZE) break
        }
      }
    }
  } catch (err) {
    console.error("[leaderboard] totals failed:", err)
    return cache?.totals // stale beats nothing; undefined lets the UI fall back
  }
  cache = { at: now(), totals: total }
  return total
}
