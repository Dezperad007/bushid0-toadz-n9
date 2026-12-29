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
  type CyclePayoutShare,
  type CycleShareEvent,
  type CycleStampKind,
  type CycleStanding,
  type TournamentCycle,
  computeTop3Payouts,
  cycleReminderWeekDueAt,
  formatPotShare,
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
  if (!client) throw new Error("Cycle standings are unavailable")
  const timed = Promise.all([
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
  const result = await Promise.race([
    timed,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Cycle standings timed out")), 8000)),
  ])
  const [activities, claims, profiles] = result
  return aggregateCycleStandings(activities, claims, profiles, cycle)
}

function stampColumn(kind: CycleStampKind): string {
  if (kind === "start") return "start_notified_at"
  if (kind === "end") return "end_notified_at"
  if (kind === "countdown") return "countdown_notified_at"
  if (kind === "countdown1") return "countdown1_notified_at"
  if (kind === "gate") return "gate_notified_at"
  return "last_reminder_notified_at"
}

function telegramColumn(kind: CycleShareEvent): string {
  if (kind === "start") return "start_telegram_at"
  if (kind === "end") return "end_telegram_at"
  if (kind === "countdown") return "countdown_telegram_at"
  if (kind === "countdown1") return "countdown1_telegram_at"
  if (kind === "gate") return "gate_telegram_at"
  return "reminder_telegram_at"
}

export async function stampCycleNotification(
  cycle: TournamentCycle,
  kind: CycleStampKind,
  at = new Date().toISOString(),
  now = Date.now(),
): Promise<boolean> {
  const client = db()
  if (!client || cycle.id == null) return false
  const column = stampColumn(kind)
  const patch: Record<string, string> = { [column]: at, updated_at: at }
  if (kind === "gate" && !cycle.startNotifiedAt) patch.start_notified_at = at
  let query = client.from("tournament_cycles").update(patch).eq("id", cycle.id)
  if (kind === "reminder") {
    const dueAt = cycleReminderWeekDueAt(cycle, now)
    if (dueAt == null) return false
    query = query.or(`${column}.is.null,${column}.lt.${new Date(dueAt).toISOString()}`)
  } else {
    query = query.is(column, null)
  }
  const { data, error } = await query.select("id")
  if (error) {
    console.warn("[cycles] stamp failed:", error.message)
    return false
  }
  return !!(data && data.length)
}

export async function releaseCycleNotification(cycle: TournamentCycle, kind: CycleStampKind): Promise<void> {
  const client = db()
  if (!client || cycle.id == null) return
  const column = stampColumn(kind)
  const patch: Record<string, string | null> = { [column]: null, updated_at: new Date().toISOString() }
  if (kind === "gate") patch.start_notified_at = cycle.startNotifiedAt
  const { error } = await client.from("tournament_cycles").update(patch).eq("id", cycle.id)
  if (error) console.warn("[cycles] release failed:", error.message)
}

export async function stampCycleTelegram(
  cycle: TournamentCycle,
  kind: CycleShareEvent,
  at = new Date().toISOString(),
): Promise<boolean> {
  const client = db()
  if (!client || cycle.id == null) return false
  const column = telegramColumn(kind)
  const { data, error } = await client
    .from("tournament_cycles")
    .update({ [column]: at, updated_at: at })
    .eq("id", cycle.id)
    .is(column, null)
    .select("id")
  if (error) {
    console.warn("[cycles] telegram stamp failed:", error.message)
    return false
  }
  return !!(data && data.length)
}

export async function releaseCycleTelegram(cycle: TournamentCycle, kind: CycleShareEvent): Promise<void> {
  const client = db()
  if (!client || cycle.id == null) return
  const column = telegramColumn(kind)
  const { error } = await client
    .from("tournament_cycles")
    .update({ [column]: null, updated_at: new Date().toISOString() })
    .eq("id", cycle.id)
  if (error) console.warn("[cycles] telegram release failed:", error.message)
}

export async function loadCyclePayouts(cycle: TournamentCycle): Promise<CyclePayoutShare[]> {
  const client = db()
  if (!client || cycle.id == null) return []
  const { data, error } = await client
    .from("tournament_cycle_payouts")
    .select("rank, fid, cycle_points, share_pct, payout_amount, display_name")
    .eq("cycle_id", cycle.id)
    .order("rank")
  if (error || !data?.length) return []
  return data.map((row) => {
    const rank = (row.rank === 2 || row.rank === 3 ? row.rank : 1) as 1 | 2 | 3
    const sharePct = Number(row.share_pct) || 0
    return {
      rank,
      sharePct,
      fid: row.fid == null ? null : Number(row.fid),
      displayName: (row.display_name as string | null) ?? null,
      cyclePoints: Number(row.cycle_points) || 0,
      dripCount: 0,
      payoutAmount: row.payout_amount == null ? null : Number(row.payout_amount),
      payoutLabel: formatPotShareSafe(sharePct, cycle),
    }
  })
}

function formatPotShareSafe(sharePct: number, cycle: TournamentCycle): string {
  return formatPotShare(sharePct, cycle.potAmount, cycle.potToken)
}

/** Record the final top 3. Idempotent. Does not send funds. */
export async function recordCycleFinalResults(cycle: TournamentCycle): Promise<{ recorded: boolean; winners: CyclePayoutShare[] }> {
  const client = db()
  if (!client || cycle.id == null) return { recorded: false, winners: [] }
  const existing = await loadCyclePayouts(cycle)
  if (existing.length >= 3) {
    await client.from("tournament_cycles").update({ status: "ended", updated_at: new Date().toISOString() }).eq("id", cycle.id)
    return { recorded: true, winners: existing }
  }
  const standings = await loadCycleStandings(cycle)
  const winners = computeTop3Payouts(standings, cycle)
  const rows = winners
    .filter((row) => row.fid != null)
    .map((row) => ({
      cycle_id: cycle.id,
      rank: row.rank,
      fid: row.fid,
      display_name: row.displayName,
      cycle_points: row.cyclePoints,
      share_pct: row.sharePct,
      payout_amount: row.payoutAmount,
      pot_token: cycle.potToken,
      status: "pending",
      updated_at: new Date().toISOString(),
    }))
  if (rows.length) {
    const { error } = await client.from("tournament_cycle_payouts").upsert(rows, { onConflict: "cycle_id,rank" })
    if (error) {
      console.warn("[cycles] payout record failed:", error.message)
      return { recorded: false, winners }
    }
  }
  await client.from("tournament_cycles").update({ status: "ended", updated_at: new Date().toISOString() }).eq("id", cycle.id)
  return { recorded: true, winners }
}

export async function resolveCurrentCycle(now = Date.now()): Promise<{
  cycle: TournamentCycle
  cycles: TournamentCycle[]
  source: "supabase" | "builtin-fallback"
}> {
  const loaded = await loadTournamentCycles()
  return { ...loaded, cycle: pickCurrentCycle(loaded.cycles, now) || defaultCycle1() }
}
