import { createClient } from "@supabase/supabase-js"
import { serviceRoleKey } from "@/lib/supabase-service-key"
import {
  aggregateCycleStandings,
  cycleFromRow,
  defaultCycle1,
  pickCurrentCycle,
  seasonSchedule,
  type CycleActivityRow,
  type CycleClaimRow,
  type CycleProfileRow,
  type CycleStampKind,
  type CycleStanding,
  type TournamentCycle,
} from "@/lib/tournament-cycles"

const PAGE = 1000

function db() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!url) return null
  return createClient(url, serviceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(2500) }),
    },
  })
}

function missingRelation(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false
  const msg = `${error.code || ""} ${error.message || ""}`.toLowerCase()
  return msg.includes("42p01") || msg.includes("does not exist") || msg.includes("schema cache")
}

async function pageAll<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; from < 200_000; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1)
    if (error) throw new Error(error.message || "page failed")
    const chunk = data || []
    rows.push(...chunk)
    if (chunk.length < PAGE) break
  }
  return rows
}

export async function loadTournamentCycles(): Promise<{ cycles: TournamentCycle[]; source: "supabase" | "builtin-fallback" }> {
  const client = db()
  if (!client) return { cycles: seasonSchedule(), source: "builtin-fallback" }
  const query = client.from("tournament_cycles").select("*").order("season_year").order("cycle_number")
  const timed = await Promise.race([
    query,
    new Promise<{ data: null; error: { message: string } }>((resolve) =>
      setTimeout(() => resolve({ data: null, error: { message: "tournament_cycles lookup timed out" } }), 2500),
    ),
  ])
  const { data, error } = timed
  if (error || !data?.length) {
    if (error && !missingRelation(error)) console.warn("[cycles] load failed, using fallback:", error.message)
    return { cycles: seasonSchedule(), source: "builtin-fallback" }
  }
  const cycles = data.map((row) => cycleFromRow(row as Record<string, unknown>)).filter(Boolean) as TournamentCycle[]
  return { cycles: cycles.length ? cycles : seasonSchedule(), source: cycles.length ? "supabase" : "builtin-fallback" }
}

export async function loadCycleStandings(cycle: TournamentCycle): Promise<CycleStanding[]> {
  const client = db()
  if (!client) return []
  try {
    const [activities, claims, profiles] = await Promise.all([
      pageAll<CycleActivityRow>((from, to) =>
        client
          .from("user_activities")
          .select("fid, activity_type, points_earned, created_at, metadata")
          .gte("created_at", cycle.startsAt)
          .lt("created_at", cycle.endsAt)
          .order("created_at", { ascending: true })
          .range(from, to),
      ),
      pageAll<CycleClaimRow>((from, to) =>
        client
          .from("token_claims")
          .select("fid, claimed_at, created_at")
          .gte("claimed_at", cycle.startsAt)
          .lt("claimed_at", cycle.endsAt)
          .order("claimed_at", { ascending: true })
          .range(from, to),
      ),
      pageAll<CycleProfileRow>((from, to) =>
        client
          .from("user_profiles")
          .select("fid, is_primary, linked_fid, wallet_address, username, display_name, custom_display_name, pfp_url, custom_pfp_url")
          .range(from, to),
      ),
    ])
    return aggregateCycleStandings(activities, claims, profiles, cycle)
  } catch (err) {
    console.warn("[cycles] standings fallback:", err instanceof Error ? err.message : err)
    return []
  }
}

export async function stampCycleNotification(
  cycle: TournamentCycle,
  kind: CycleStampKind,
  at = new Date().toISOString(),
): Promise<boolean> {
  const client = db()
  if (!client || cycle.id == null) return false
  const column =
    kind === "start"
      ? "start_notified_at"
      : kind === "end"
        ? "end_notified_at"
        : kind === "countdown"
          ? "countdown_notified_at"
          : kind === "countdown1"
            ? "countdown1_notified_at"
            : kind === "gate"
              ? "gate_notified_at"
              : "last_reminder_notified_at"
  const patch: Record<string, string> = { [column]: at, updated_at: at }
  // Gate-opens also marks the start ping so the next daily cron does not send start again.
  if (kind === "gate" && !cycle.startNotifiedAt) patch.start_notified_at = at
  let query = client.from("tournament_cycles").update(patch).eq("id", cycle.id)
  if (kind !== "reminder") query = query.is(column, null)
  const { data, error } = await query.select("id")
  if (error) {
    console.warn("[cycles] stamp failed:", error.message)
    return false
  }
  return !!(data && data.length)
}

export async function resolveCurrentCycle(now = Date.now()): Promise<{
  cycle: TournamentCycle
  cycles: TournamentCycle[]
  source: "supabase" | "builtin-fallback"
}> {
  const loaded = await loadTournamentCycles()
  return { ...loaded, cycle: pickCurrentCycle(loaded.cycles, now) || defaultCycle1() }
}
