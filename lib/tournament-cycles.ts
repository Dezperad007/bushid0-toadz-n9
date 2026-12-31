/**
 * Tournament Cycles: 7 sequential windows per season, Cycle 1 scoring, 50/30/20
 * top-3 pots, and dedicated Toad God notification copy + trigger selection.
 * Pure helpers only so tests can load this file with Node type stripping.
 */

export const CYCLES_PER_SEASON = 7
export const CYCLE_DURATION_DAYS = 49
export const CYCLE_GAP_DAYS = 3
export const DEFAULT_PAYOUT_SPLIT = [50, 30, 20] as const
export const DEFAULT_SEASON_YEAR = 2027
export const CYCLE_LEADERBOARD_PATH = "/leaderboard?tab=cycle"

/** Seven Bushidō principles, one per Tournament Cycle. */
export const CYCLE_VIRTUES = [
  { cycleNumber: 1, name: "Gi", meaning: "Integrity / Rectitude" },
  { cycleNumber: 2, name: "Yu", meaning: "Courage" },
  { cycleNumber: 3, name: "Jin", meaning: "Benevolence" },
  { cycleNumber: 4, name: "Rei", meaning: "Respect" },
  { cycleNumber: 5, name: "Makoto", meaning: "Honesty" },
  { cycleNumber: 6, name: "Meiyo", meaning: "Honor" },
  { cycleNumber: 7, name: "Chugi", meaning: "Loyalty" },
] as const

export function cycleVirtue(cycleNumber: number) {
  return CYCLE_VIRTUES[clampCycleNumber(cycleNumber) - 1]
}

/** User-facing cycle name, e.g. "Cycle 1 Gi". */
export function cycleDisplayName(cycleNumber: number): string {
  const n = clampCycleNumber(cycleNumber)
  return `Cycle ${n} ${cycleVirtue(n).name}`
}

export function cycleTitleFromStored(cycleNumber: number, stored?: unknown): string {
  const named = cycleDisplayName(cycleNumber)
  const title = String(stored ?? "").trim()
  if (!title || /^Cycle \d+$/i.test(title)) return named
  return title
}

export type CycleShareArtVariant = 1 | 2

export function parseCycleShareArtVariant(value: unknown): CycleShareArtVariant | null {
  if (value === 2 || value === "2") return 2
  if (value === 1 || value === "1") return 1
  return null
}

export function cycleWeekIndex(startsAt: string, now = Date.now()): number {
  const starts = utcMs(startsAt)
  if (!Number.isFinite(starts) || now < starts) return 0
  return Math.floor((now - starts) / WEEKLY_REMINDER_MS)
}

/** Cycle 1 Gi reminders alternate Sumi-e (week 1, 3, …) and War Drums (week 2, 4, …). */
export function cycleReminderArtVariant(
  cycleNumber: number,
  opts: { variant?: unknown; now?: number; startsAt?: string } = {},
): CycleShareArtVariant {
  const explicit = parseCycleShareArtVariant(opts.variant)
  if (explicit) return explicit
  if (clampCycleNumber(cycleNumber) !== 1) return 1
  const startsAt = opts.startsAt || defaultCycle1().startsAt
  const week = Math.max(1, cycleWeekIndex(startsAt, opts.now ?? Date.now()))
  return week % 2 === 1 ? 1 : 2
}

export function cycleNotificationTargetPath(
  cycleNumber: number,
  kind: CycleShareEvent,
  art?: CycleShareArtVariant,
): string {
  const n = clampCycleNumber(cycleNumber)
  const variant = kind === "reminder" && n === 1 && art ? `&art=${art}` : ""
  return `/share/cycle/${n}?event=${kind}&share=1${variant}`
}
/**
 * Cycle leaderboard weights only. All-Time points and claimable points stay unweighted.
 * Super Toby game scores count 5x. Share rewards count 0.5x. Daily reveals count 0.25x.
 * Every other positive activity, including logins, counts 1x.
 */
export const CYCLE_SCORE_WEIGHTS = {
  game: 5,
  share: 0.5,
  reveal: 0.25,
  default: 1,
} as const

export const CYCLE_SCORE_GAME_TYPES = ["game_score"] as const
export const CYCLE_SCORE_REVEAL_TYPES = ["market_refresh"] as const
export const CYCLE_SCORE_SHARE_TYPES = ["app_share", "claim_share"] as const
export const CYCLE_SCORE_EXCLUDED_TYPES = ["weekly_reset", "game_session", "wallet_auth"] as const

export function cycleActivityWeight(activityType: string | null | undefined): number {
  const type = String(activityType || "")
  if ((CYCLE_SCORE_EXCLUDED_TYPES as readonly string[]).includes(type)) return 0
  if ((CYCLE_SCORE_GAME_TYPES as readonly string[]).includes(type)) return CYCLE_SCORE_WEIGHTS.game
  if ((CYCLE_SCORE_SHARE_TYPES as readonly string[]).includes(type)) return CYCLE_SCORE_WEIGHTS.share
  if ((CYCLE_SCORE_REVEAL_TYPES as readonly string[]).includes(type)) return CYCLE_SCORE_WEIGHTS.reveal
  return CYCLE_SCORE_WEIGHTS.default
}

export function weightedCyclePoints(activityType: string | null | undefined, pointsEarned: number | null | undefined): number {
  const pts = Math.max(0, Number(pointsEarned) || 0)
  return pts * cycleActivityWeight(activityType)
}

export const WEEKLY_REMINDER_MS = 7 * 24 * 60 * 60 * 1000
export const END_COLLISION_GUARD_MS = 24 * 60 * 60 * 1000

export type CycleDbStatus = "upcoming" | "active" | "ended" | "finalized"
export type CycleLiveState = "upcoming" | "active" | "ended" | "finalized"
export type CycleNotifyKind = "start" | "end" | "reminder"
export type CycleOneOffKind = "countdown" | "countdown1" | "gate"
export type CycleShareEvent = CycleNotifyKind | CycleOneOffKind
export type CycleStampKind = CycleNotifyKind | CycleOneOffKind

export interface TournamentCycle {
  id?: number
  cycleNumber: number
  seasonYear: number
  title: string
  status: CycleDbStatus
  startsAt: string
  endsAt: string
  potLabel: string
  potAmount: number | null
  potToken: string | null
  payoutSplit: number[]
  startNotifiedAt: string | null
  endNotifiedAt: string | null
  lastReminderNotifiedAt: string | null
  countdownNotifiedAt: string | null
  countdown1NotifiedAt: string | null
  gateNotifiedAt: string | null
  countdownTelegramAt: string | null
  countdown1TelegramAt: string | null
  gateTelegramAt: string | null
  startTelegramAt: string | null
  reminderTelegramAt: string | null
  endTelegramAt: string | null
}

export interface CycleActivityRow {
  fid: number
  activity_type?: string | null
  points_earned?: number | null
  created_at: string
  metadata?: Record<string, unknown> | null
}

export interface CycleClaimRow {
  fid: number
  claimed_at?: string | null
  created_at?: string | null
}

export interface CycleProfileRow {
  fid: number
  is_primary?: boolean | null
  linked_fid?: number | null
  wallet_address?: string | null
  username?: string | null
  display_name?: string | null
  custom_display_name?: string | null
  pfp_url?: string | null
  custom_pfp_url?: string | null
}

export interface CycleStanding {
  fid: number
  username: string
  displayName: string
  pfpUrl?: string
  walletAddress?: string | null
  cyclePoints: number
  dripCount: number
  highScore: number
  gamesPlayed: number
  firstEventAt: string
  lastEventAt: string
  rank: number
}

export interface CyclePayoutShare {
  rank: 1 | 2 | 3
  sharePct: number
  fid: number | null
  displayName: string | null
  cyclePoints: number
  dripCount: number
  payoutAmount: number | null
  payoutLabel: string
}

export interface CycleNotificationCopy {
  kind: CycleShareEvent
  cycleNumber: number
  title: string
  body: string
  shortTitle: string
  shortBody: string
  xText: string
  castText: string
  targetPath: string
}

export const X_INTENT_LIMIT = 280
export const X_URL_WEIGHT = 23
export const FARCASTER_CAST_LIMIT = 320
export const FARCASTER_TITLE_LIMIT = 32
export const FARCASTER_BODY_LIMIT = 128

export function cycleXIntentLength(text: string): number {
  return Array.from(text).length + 1 + X_URL_WEIGHT
}

const CYCLE_1_COUNTDOWN1_BODY =
  "The pond has gone quiet, and the old toads know why. Tomorrow the first of seven cycles awakens: Cycle 1 Gi, a seven-week tournament on the Cycle leaderboard. Every toad starts from zero. Play Super Toby, reveal daily and share to climb, and when the cycle closes, the top 3 split the $111.11 Toad Hoard, or more if fate wills it. It begins Dec 31, 7 PM ET (00:00 UTC). Rest now, for the righteous leap first."

const CYCLE_1_GATE_BODY =
  "The silence is broken. Cycle 1 Gi has begun, and for seven weeks the pond will remember every leap. Super Toby points count the most on the Cycle leaderboard, with shares and daily reveals adding to your climb. When the cycle ends Feb 18, 7 PM ET, the top 3 split the $111.11 Toad Hoard, or more if fate wills it. 義 means righteousness. Leap true, and let the Toad God judge the rest."

const CYCLE_1_COUNTDOWN1_SHORT_BODY = "Seven weeks. One Toad Hoard. Cycle 1 Gi opens tomorrow, Dec 31, 7 PM ET (00:00 UTC)."
const CYCLE_1_GATE_SHORT_BODY = "The seven-week tournament is open. Play Super Toby and climb. The top 3 split the Toad Hoard."

function cyclePotPhrase(potDisplay?: string | null): string {
  const pot = (potDisplay || "").trim()
  if (!pot || pot.toUpperCase() === "TBD") return "the Toad Hoard"
  return `the ${pot} Toad Hoard`
}

export function cycleShortCopy(
  kind: CycleShareEvent,
  cycleNumber: number,
  startLabel?: string,
): { shortTitle: string; shortBody: string; xText: string; castText: string } {
  const n = clampCycleNumber(cycleNumber)
  const name = cycleDisplayName(n)
  const start = startLabel || formatCycleStartLabel(seasonSchedule()[n - 1]?.startsAt || defaultCycle1().startsAt)
  const copy =
    kind === "countdown"
      ? {
          shortTitle: `3 Days — ${name}`,
          shortBody: `Opens ${start}. The third sun rises over the sealed torii.`,
          xText: `3 days. The third sun rises over the sealed torii. ${name} opens ${start}.`,
        }
      : kind === "countdown1"
        ? {
            shortTitle: `1 Day — ${name}`,
            shortBody: n === 1 ? CYCLE_1_COUNTDOWN1_SHORT_BODY : `Opens tomorrow, ${start}. Seven weeks, one Toad Hoard.`,
            xText: `One moon remains. ${name} opens tomorrow, ${start}.`,
          }
        : kind === "gate"
          ? {
              shortTitle: `${name} Gate Opens`,
              shortBody: n === 1 ? CYCLE_1_GATE_SHORT_BODY : "The seven-week tournament is open. Play Super Toby and climb. The top 3 split the Toad Hoard.",
              xText: `The gate of 義 is open. ${name} begins. Leap and claim the Toad Hoard.`,
            }
          : kind === "end"
            ? {
                shortTitle: `${name} Is Sealed`,
                shortBody: "The waters still. Top three split the Toad Hoard 50/30/20.",
                xText: `${name} is sealed. The Toad Hoard divides 50/30/20 among the top three.`,
              }
            : kind === "reminder"
              ? {
                  shortTitle: `${name} Rolls On`,
                  shortBody: "Another week on the pond. Keep leaping for the Toad Hoard.",
                  xText: `${name} rolls on. Keep leaping. Only the top three share the Toad Hoard.`,
                }
              : {
                  shortTitle: `${name} Begins`,
                  shortBody: "Leap in Super Toby. The top three share the Toad Hoard.",
                  xText: `${name} begins. Leap through Super Toby. The top three share the Toad Hoard.`,
                }
  return { ...copy, castText: `${copy.shortTitle}. ${copy.shortBody}` }
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

function utcMs(iso: string): number {
  return new Date(iso).getTime()
}

function iso(ms: number): string {
  return new Date(ms).toISOString()
}

export function clampCycleNumber(value: unknown): number {
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1) return 1
  if (n > CYCLES_PER_SEASON) return CYCLES_PER_SEASON
  return n
}

export function normalizePayoutSplit(split: unknown): number[] {
  if (Array.isArray(split) && split.length >= 3) {
    const next = split.slice(0, 3).map((v) => Math.max(0, Number(v) || 0))
    if (next[0] + next[1] + next[2] === 100) return next
  }
  return [...DEFAULT_PAYOUT_SPLIT]
}

/** Seven sequential windows: 49 days on, 3-day gap, starting 1 Jan of `seasonYear`. */
export function seasonSchedule(seasonYear = DEFAULT_SEASON_YEAR): TournamentCycle[] {
  const start0 = Date.UTC(seasonYear, 0, 1, 0, 0, 0, 0)
  const slotDays = CYCLE_DURATION_DAYS + CYCLE_GAP_DAYS
  return Array.from({ length: CYCLES_PER_SEASON }, (_, i) => {
    const cycleNumber = i + 1
    const starts = start0 + i * slotDays * MS_PER_DAY
    const ends = starts + CYCLE_DURATION_DAYS * MS_PER_DAY
    return {
      cycleNumber,
      seasonYear,
      title: cycleDisplayName(cycleNumber),
      status: "upcoming" as const,
      startsAt: iso(starts),
      endsAt: iso(ends),
      potLabel: "TBD",
      potAmount: null,
      potToken: null,
      payoutSplit: [...DEFAULT_PAYOUT_SPLIT],
      startNotifiedAt: null,
      endNotifiedAt: null,
      lastReminderNotifiedAt: null,
      countdownNotifiedAt: null,
      countdown1NotifiedAt: null,
      gateNotifiedAt: null,
      countdownTelegramAt: null,
      countdown1TelegramAt: null,
      gateTelegramAt: null,
      startTelegramAt: null,
      reminderTelegramAt: null,
      endTelegramAt: null,
    }
  })
}

export function defaultCycle1(seasonYear = DEFAULT_SEASON_YEAR): TournamentCycle {
  return seasonSchedule(seasonYear)[0]
}

export function cycleFromRow(row: Record<string, unknown> | null | undefined): TournamentCycle | null {
  if (!row) return null
  const cycleNumber = clampCycleNumber(row.cycle_number ?? row.cycleNumber)
  const seasonYear = Number(row.season_year ?? row.seasonYear) || DEFAULT_SEASON_YEAR
  const startsAt = String(row.starts_at ?? row.startsAt ?? "")
  const endsAt = String(row.ends_at ?? row.endsAt ?? "")
  if (!startsAt || !endsAt) return null
  const statusRaw = String(row.status ?? "upcoming")
  const status: CycleDbStatus =
    statusRaw === "active" || statusRaw === "ended" || statusRaw === "finalized" ? statusRaw : "upcoming"
  return {
    id: row.id != null ? Number(row.id) : undefined,
    cycleNumber,
    seasonYear,
    title: cycleTitleFromStored(cycleNumber, row.title),
    status,
    startsAt,
    endsAt,
    potLabel: String(row.pot_label ?? row.potLabel ?? "TBD") || "TBD",
    potAmount: row.pot_amount == null && row.potAmount == null ? null : Number(row.pot_amount ?? row.potAmount),
    potToken: (row.pot_token ?? row.potToken ?? null) as string | null,
    payoutSplit: normalizePayoutSplit(row.payout_split ?? row.payoutSplit),
    startNotifiedAt: (row.start_notified_at ?? row.startNotifiedAt ?? null) as string | null,
    endNotifiedAt: (row.end_notified_at ?? row.endNotifiedAt ?? null) as string | null,
    lastReminderNotifiedAt: (row.last_reminder_notified_at ?? row.lastReminderNotifiedAt ?? null) as string | null,
    countdownNotifiedAt: (row.countdown_notified_at ?? row.countdownNotifiedAt ?? null) as string | null,
    countdown1NotifiedAt: (row.countdown1_notified_at ?? row.countdown1NotifiedAt ?? null) as string | null,
    gateNotifiedAt: (row.gate_notified_at ?? row.gateNotifiedAt ?? null) as string | null,
    countdownTelegramAt: (row.countdown_telegram_at ?? row.countdownTelegramAt ?? null) as string | null,
    countdown1TelegramAt: (row.countdown1_telegram_at ?? row.countdown1TelegramAt ?? null) as string | null,
    gateTelegramAt: (row.gate_telegram_at ?? row.gateTelegramAt ?? null) as string | null,
    startTelegramAt: (row.start_telegram_at ?? row.startTelegramAt ?? null) as string | null,
    reminderTelegramAt: (row.reminder_telegram_at ?? row.reminderTelegramAt ?? null) as string | null,
    endTelegramAt: (row.end_telegram_at ?? row.endTelegramAt ?? null) as string | null,
  }
}

export function liveCycleState(cycle: TournamentCycle, now = Date.now()): CycleLiveState {
  if (cycle.status === "finalized") return "finalized"
  const t = typeof now === "number" ? now : Date.now()
  if (t < utcMs(cycle.startsAt)) return "upcoming"
  if (t < utcMs(cycle.endsAt)) return "active"
  return "ended"
}

export function pickCurrentCycle(cycles: TournamentCycle[], now = Date.now()): TournamentCycle {
  const list = cycles.length ? cycles : seasonSchedule()
  const active = list.find((c) => liveCycleState(c, now) === "active")
  if (active) return active
  const upcoming = list
    .filter((c) => liveCycleState(c, now) === "upcoming")
    .sort((a, b) => utcMs(a.startsAt) - utcMs(b.startsAt))[0]
  const justEnded = list
    .filter((c) => now >= utcMs(c.endsAt))
    .sort((a, b) => utcMs(b.endsAt) - utcMs(a.endsAt))[0]
  // During the gap, keep the just-ended cycle on the board until the next one starts.
  if (justEnded && upcoming && now < utcMs(upcoming.startsAt)) return justEnded
  if (upcoming) return upcoming
  return justEnded || defaultCycle1()
}

export function timeRemaining(cycle: TournamentCycle, now = Date.now()): {
  state: CycleLiveState
  totalMs: number
  days: number
  hours: number
  minutes: number
  seconds: number
  display: string
} {
  const state = liveCycleState(cycle, now)
  const target = state === "upcoming" ? utcMs(cycle.startsAt) : utcMs(cycle.endsAt)
  const totalMs = Math.max(0, target - now)
  const totalSeconds = Math.floor(totalMs / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const display =
    state === "ended" || state === "finalized"
      ? "Cycle sealed"
      : `${days}d ${hours}h ${minutes}m ${seconds}s`
  return { state, totalMs, days, hours, minutes, seconds, display }
}

export function inCycleWindow(timestamp: string | null | undefined, cycle: TournamentCycle): boolean {
  if (!timestamp) return false
  const t = utcMs(timestamp)
  if (!Number.isFinite(t)) return false
  return t >= utcMs(cycle.startsAt) && t < utcMs(cycle.endsAt)
}

export function canonicalCycleFid(fid: number, profiles: Map<number, CycleProfileRow>): number {
  const row = profiles.get(fid)
  if (row && row.is_primary === false && row.linked_fid) return Number(row.linked_fid)
  return fid
}

function profileFor(fid: number, profiles: Map<number, CycleProfileRow>): CycleProfileRow | undefined {
  return profiles.get(fid)
}

function emptyStanding(fid: number, profile?: CycleProfileRow): CycleStanding {
  return {
    fid,
    username: profile?.username || `user${fid}`,
    displayName: profile?.custom_display_name || profile?.display_name || `Toad ${fid}`,
    pfpUrl: profile?.custom_pfp_url || profile?.pfp_url || undefined,
    walletAddress: profile?.wallet_address ?? null,
    cyclePoints: 0,
    dripCount: 0,
    highScore: 0,
    gamesPlayed: 0,
    firstEventAt: "",
    lastEventAt: "",
    rank: 0,
  }
}

function touch(standing: CycleStanding, at: string) {
  if (!standing.firstEventAt || at < standing.firstEventAt) standing.firstEventAt = at
  if (!standing.lastEventAt || at > standing.lastEventAt) standing.lastEventAt = at
}

/**
 * Combine Super Toby / app points and drip claims inside the cycle window,
 * folding linked wallet + Farcaster fids onto the primary profile.
 */
export function aggregateCycleStandings(
  activities: CycleActivityRow[],
  claims: CycleClaimRow[],
  profiles: CycleProfileRow[],
  cycle: TournamentCycle,
): CycleStanding[] {
  const byFid = new Map<number, CycleProfileRow>()
  for (const p of profiles) byFid.set(Number(p.fid), p)

  const standings = new Map<number, CycleStanding>()
  const ensure = (rawFid: number) => {
    const fid = canonicalCycleFid(rawFid, byFid)
    let row = standings.get(fid)
    if (!row) {
      row = emptyStanding(fid, profileFor(fid, byFid) || profileFor(rawFid, byFid))
      standings.set(fid, row)
    }
    return row
  }

  const weighted = new Map<number, number>()
  for (const activity of activities) {
    if (!inCycleWindow(activity.created_at, cycle)) continue
    const type = String(activity.activity_type || "")
    if (cycleActivityWeight(type) === 0) continue
    const row = ensure(Number(activity.fid))
    weighted.set(row.fid, (weighted.get(row.fid) || 0) + weightedCyclePoints(type, activity.points_earned))
    if (type === "game_score") {
      row.gamesPlayed += 1
      const score = Number(activity.metadata?.score) || 0
      if (score > row.highScore) row.highScore = score
    }
    touch(row, activity.created_at)
  }
  for (const [fid, points] of weighted) {
    const row = standings.get(fid)
    if (row) row.cyclePoints = Math.round(points)
  }

  for (const claim of claims) {
    const at = claim.claimed_at || claim.created_at
    if (!inCycleWindow(at, cycle)) continue
    const row = ensure(Number(claim.fid))
    row.dripCount += 1
    touch(row, at as string)
  }

  return rankCycleStandings([...standings.values()].filter((s) => s.cyclePoints > 0 || s.dripCount > 0 || s.gamesPlayed > 0))
}

/** cycle points desc, drips desc, Super Toby high score desc, earliest event, then fid. */
export function compareCycleStandings(a: CycleStanding, b: CycleStanding): number {
  if (b.cyclePoints !== a.cyclePoints) return b.cyclePoints - a.cyclePoints
  if (b.dripCount !== a.dripCount) return b.dripCount - a.dripCount
  if (b.highScore !== a.highScore) return b.highScore - a.highScore
  const aFirst = a.firstEventAt || "9999"
  const bFirst = b.firstEventAt || "9999"
  if (aFirst !== bFirst) return aFirst < bFirst ? -1 : 1
  return a.fid - b.fid
}

export function rankCycleStandings(rows: CycleStanding[]): CycleStanding[] {
  return [...rows].sort(compareCycleStandings).map((row, i) => ({ ...row, rank: i + 1 }))
}

export function formatCycleDateRange(cycle: TournamentCycle): string {
  const start = new Date(cycle.startsAt)
  const end = new Date(Math.max(Date.parse(cycle.startsAt), Date.parse(cycle.endsAt) - 1))
  const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", timeZone: "UTC" }
  return `${start.toLocaleDateString("en-US", opts)} – ${end.toLocaleDateString("en-US", opts)} UTC`
}

/** Readable Cycle start for notification and share copy, e.g. Dec 31, 7 PM ET (00:00 UTC). */
export function formatCycleStartLabel(startsAt: string): string {
  const ms = Date.parse(startsAt)
  if (!Number.isFinite(ms)) return "Dec 31, 7 PM ET (00:00 UTC)"
  const date = new Date(ms)
  const etParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date)
  const pick = (type: Intl.DateTimeFormatPartTypes) => etParts.find((part) => part.type === type)?.value || ""
  const minute = pick("minute")
  const etTime = minute === "00" ? `${pick("hour")} ${pick("dayPeriod")}` : `${pick("hour")}:${minute} ${pick("dayPeriod")}`
  const utc = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date)
  return `${pick("month")} ${pick("day")}, ${etTime} ET (${utc} UTC)`
}

const FIAT_SYMBOLS: Record<string, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
}

function potTokenCode(token: string | null | undefined): string {
  return (token || "").trim().toUpperCase()
}

function isFiatPotToken(token: string | null | undefined): boolean {
  const code = potTokenCode(token)
  return code === "USD" || code === "EUR" || code === "GBP" || code === "CAD" || code === "AUD"
}

/** Truncate toward zero so repeating fiat digits stay visible, e.g. 55.555 -> 55.55. */
export function truncatePotAmount(amount: number, digits: number): number {
  const factor = 10 ** digits
  const scaled = amount * factor
  const bump = scaled >= 0 ? 1e-8 : -1e-8
  return Math.trunc(scaled + bump) / factor
}

function formatFiatPotAmount(amount: number, token: string): string {
  const code = potTokenCode(token)
  const truncated = truncatePotAmount(amount, 2)
  const body = truncated.toFixed(2)
  const symbol = FIAT_SYMBOLS[code]
  return symbol ? `${symbol}${body}` : `${body} ${code}`
}

function formatCryptoPotAmount(amount: number): string {
  if (Number.isInteger(amount)) return amount.toLocaleString("en-US")
  return amount.toFixed(4).replace(/\.?0+$/, "")
}

export function formatPotDisplay(cycle: TournamentCycle): string {
  const label = (cycle.potLabel || "").trim()
  if (label && label.toUpperCase() !== "TBD") return label
  if (cycle.potAmount != null && Number.isFinite(cycle.potAmount) && cycle.potToken) {
    if (isFiatPotToken(cycle.potToken)) return formatFiatPotAmount(cycle.potAmount, cycle.potToken)
    return `${formatCryptoPotAmount(cycle.potAmount)} ${cycle.potToken}`
  }
  if (cycle.potAmount != null && Number.isFinite(cycle.potAmount)) {
    return formatCryptoPotAmount(cycle.potAmount)
  }
  return label || "TBD"
}

export function formatPotShare(sharePct: number, potAmount: number | null, potToken: string | null): string {
  if (potAmount != null && Number.isFinite(potAmount)) {
    const amount = (potAmount * sharePct) / 100
    if (isFiatPotToken(potToken)) return `${formatFiatPotAmount(amount, potToken || "USD")} (${sharePct}%)`
    const pretty = formatCryptoPotAmount(amount)
    return potToken ? `${pretty} ${potToken} (${sharePct}%)` : `${pretty} (${sharePct}%)`
  }
  return `${sharePct}% of the Toad Hoard`
}

export function computeTop3Payouts(
  standings: CycleStanding[],
  cycle: TournamentCycle,
): CyclePayoutShare[] {
  const split = normalizePayoutSplit(cycle.payoutSplit)
  return ([1, 2, 3] as const).map((rank, i) => {
    const row = standings[i]
    const sharePct = split[i] ?? DEFAULT_PAYOUT_SPLIT[i]
    return {
      rank,
      sharePct,
      fid: row?.fid ?? null,
      displayName: row?.displayName ?? null,
      cyclePoints: row?.cyclePoints ?? 0,
      dripCount: row?.dripCount ?? 0,
      payoutAmount:
        cycle.potAmount != null && Number.isFinite(cycle.potAmount)
          ? (cycle.potAmount * sharePct) / 100
          : null,
      payoutLabel: formatPotShare(sharePct, cycle.potAmount, cycle.potToken),
    }
  })
}

export function cycleStartNotification(cycleNumber: number, _opts: { potLabel?: string; split?: number[] } = {}): CycleNotificationCopy {
  const n = clampCycleNumber(cycleNumber)
  const body =
    n === 1
      ? "The first of seven turns of the pond has awakened. Leap through Super Toby, gather your points, and draw from the rune drips—only three shall rise to claim the Toad Hoard when the waters still."
      : `Turn ${n} of seven across the pond has awakened. Leap through Super Toby, gather your points, and draw from the rune drips—only three shall rise to claim the Toad Hoard when the waters still.`
  return {
    kind: "start",
    cycleNumber: n,
    title: `The Mist Parts — ${cycleDisplayName(n)} Begins`,
    body,
    targetPath: cycleNotificationTargetPath(n, "start"),
    ...cycleShortCopy("start", n),
  }
}

export function cycleEndNotification(cycleNumber: number, opts: { split?: number[] } = {}): CycleNotificationCopy {
  const n = clampCycleNumber(cycleNumber)
  const split = normalizePayoutSplit(opts.split)
  const splitLabel = `${split[0]}/${split[1]}/${split[2]}`
  return {
    kind: "end",
    cycleNumber: n,
    title: `The Waters Still — ${cycleDisplayName(n)} Is Sealed`,
    body: `The Toad God has weighed every leap, point, and rune drip. ${cycleDisplayName(n)} closes now, and the Toad Hoard divides ${splitLabel} among the top three. Rest beneath the willow—the next cycle stirs soon.`,
    targetPath: cycleNotificationTargetPath(n, "end"),
    ...cycleShortCopy("end", n),
  }
}

export function cycleReminderNotification(
  cycleNumber: number,
  opts: { daysRemaining?: number | null; now?: number; startsAt?: string; art?: unknown } = {},
): CycleNotificationCopy {
  const n = clampCycleNumber(cycleNumber)
  const days = opts.daysRemaining
  const remain =
    days != null && Number.isFinite(days) && days >= 0
      ? ` ${Math.floor(days)} day${Math.floor(days) === 1 ? " remains" : "s remain"}.`
      : ""
  const art = cycleReminderArtVariant(n, { variant: opts.art, now: opts.now, startsAt: opts.startsAt })
  return {
    kind: "reminder",
    cycleNumber: n,
    title: `The Pond Ripples — ${cycleDisplayName(n)} Rolls On`,
    body: `Another week drifts beneath the mist.${remain} Keep leaping in Super Toby, stacking points, and claiming rune drips—only the top three will share the Toad Hoard when ${cycleDisplayName(n)} seals.`,
    targetPath: cycleNotificationTargetPath(n, "reminder", art),
    ...cycleShortCopy("reminder", n),
  }
}

export function cycleCountdownNotification(cycleNumber: number, startsAt?: string): CycleNotificationCopy {
  const n = clampCycleNumber(cycleNumber)
  const startLabel = formatCycleStartLabel(startsAt || defaultCycle1().startsAt)
  return {
    kind: "countdown",
    cycleNumber: n,
    title: `3 Days Remain — ${cycleDisplayName(n)} Draws Near`,
    body: `The third sun rises over the rope-sealed torii. Two moons keep watch while three Tobys wait by the pond. ${cycleDisplayName(n)} opens in 3 days, at ${startLabel}. The hourglass turns—keep your leap righteous, for the gate of 義 is near.`,
    targetPath: cycleNotificationTargetPath(n, "countdown"),
    ...cycleShortCopy("countdown", n, startLabel),
  }
}

export function cycleCountdown1Notification(
  cycleNumber: number,
  startsAt?: string,
  potDisplay?: string | null,
): CycleNotificationCopy {
  const n = clampCycleNumber(cycleNumber)
  const scheduled = seasonSchedule()[n - 1]
  const startLabel = formatCycleStartLabel(startsAt || scheduled?.startsAt || defaultCycle1().startsAt)
  const name = cycleDisplayName(n)
  const body =
    n === 1
      ? CYCLE_1_COUNTDOWN1_BODY
      : `The pond has gone quiet, and the old toads know why. Tomorrow ${name} awakens, a seven-week tournament on the Cycle leaderboard. Every toad starts from zero. Play Super Toby, reveal daily and share to climb, and when the cycle closes, the top 3 split ${cyclePotPhrase(potDisplay)}. It begins ${startLabel}. Rest now, for the true leap first.`
  return {
    kind: "countdown1",
    cycleNumber: n,
    title: `One Moon Remains — ${name} Opens Tomorrow`,
    body,
    targetPath: cycleNotificationTargetPath(n, "countdown1"),
    ...cycleShortCopy("countdown1", n, startLabel),
  }
}

export function cycleGateNotification(
  cycleNumber: number,
  opts: { endsAt?: string; potDisplay?: string | null } = {},
): CycleNotificationCopy {
  const n = clampCycleNumber(cycleNumber)
  const scheduled = seasonSchedule()[n - 1]
  const endLabel = formatCycleStartLabel(opts.endsAt || scheduled?.endsAt || defaultCycle1().endsAt)
  const name = cycleDisplayName(n)
  const body =
    n === 1
      ? CYCLE_1_GATE_BODY
      : `The silence is broken. ${name} has begun, and for seven weeks the pond will remember every leap. Super Toby points count the most on the Cycle leaderboard, with shares and daily reveals adding to your climb. When the cycle ends ${endLabel}, the top 3 split ${cyclePotPhrase(opts.potDisplay)}. Leap true, and let the Toad God judge the rest.`
  return {
    kind: "gate",
    cycleNumber: n,
    title: `${name} Begins — The Gate of 義 Opens`,
    body,
    targetPath: cycleNotificationTargetPath(n, "gate"),
    ...cycleShortCopy("gate", n),
  }
}

export function cycleNotificationCopy(
  kind: CycleShareEvent,
  cycle: TournamentCycle,
  now = Date.now(),
): CycleNotificationCopy {
  if (kind === "start") return cycleStartNotification(cycle.cycleNumber, { potLabel: cycle.potLabel, split: cycle.payoutSplit })
  if (kind === "end") return cycleEndNotification(cycle.cycleNumber, { split: cycle.payoutSplit })
  if (kind === "countdown") return cycleCountdownNotification(cycle.cycleNumber, cycle.startsAt)
  if (kind === "countdown1") return cycleCountdown1Notification(cycle.cycleNumber, cycle.startsAt, formatPotDisplay(cycle))
  if (kind === "gate") return cycleGateNotification(cycle.cycleNumber, { endsAt: cycle.endsAt, potDisplay: formatPotDisplay(cycle) })
  const remaining = timeRemaining(cycle, now)
  return cycleReminderNotification(cycle.cycleNumber, {
    daysRemaining: remaining.days,
    now,
    startsAt: cycle.startsAt,
  })
}

export function parseCycleOneOffEvent(value: unknown): CycleOneOffKind | null {
  return value === "countdown" || value === "countdown1" || value === "gate" ? value : null
}

/** Gate-opens satisfies the Cycle 1 start ping so the next daily cron does not send start again. */
export function cycleStartAlreadyAnnounced(cycle: TournamentCycle): boolean {
  return Boolean(cycle.startNotifiedAt || cycle.gateNotifiedAt)
}

export function selectCycleOneOffJob(
  cycle: TournamentCycle,
  event: CycleOneOffKind,
  now = Date.now(),
): CycleOneOffKind | null {
  if (cycle.cycleNumber !== 1) return null
  if (event === "countdown") {
    if (cycle.countdownNotifiedAt) return null
    if (now >= utcMs(cycle.startsAt)) return null
    return "countdown"
  }
  if (event === "countdown1") {
    if (cycle.countdown1NotifiedAt) return null
    if (now >= utcMs(cycle.startsAt)) return null
    return "countdown1"
  }
  if (cycle.gateNotifiedAt) return null
  if (now < utcMs(cycle.startsAt)) return null
  return "gate"
}

/**
 * Pick at most one cycle notification. Start and end win over the weekly
 * reminder; the reminder never fires in the last 24h of a cycle.
 */
export function selectCycleNotificationJob(
  cycle: TournamentCycle,
  now = Date.now(),
): CycleNotifyKind | null {
  const starts = utcMs(cycle.startsAt)
  const ends = utcMs(cycle.endsAt)
  if (now >= starts && !cycleStartAlreadyAnnounced(cycle)) return "start"
  if (now >= ends && !cycle.endNotifiedAt) return "end"

  const active = now >= starts && now < ends
  if (!active || !cycleStartAlreadyAnnounced(cycle)) return null
  if (ends - now <= END_COLLISION_GUARD_MS) return null

  const week = Math.floor((now - starts) / WEEKLY_REMINDER_MS)
  if (week < 1) return null
  const dueAt = starts + week * WEEKLY_REMINDER_MS
  if (now < dueAt) return null
  const last = cycle.lastReminderNotifiedAt ? utcMs(cycle.lastReminderNotifiedAt) : 0
  if (last >= dueAt) return null
  return "reminder"
}

export function cycleReminderWeekDueAt(cycle: TournamentCycle, now = Date.now()): number | null {
  const starts = utcMs(cycle.startsAt)
  const week = Math.floor((now - starts) / WEEKLY_REMINDER_MS)
  if (week < 1) return null
  return starts + week * WEEKLY_REMINDER_MS
}

export function cycleShareEventReleased(cycle: TournamentCycle, event: CycleShareEvent, now = Date.now()): boolean {
  const starts = utcMs(cycle.startsAt)
  const ends = utcMs(cycle.endsAt)
  if (event === "countdown") return Boolean(cycle.countdownNotifiedAt)
  if (event === "countdown1") return Boolean(cycle.countdown1NotifiedAt)
  if (event === "gate") return Boolean(cycle.gateNotifiedAt) || now >= starts
  if (event === "start") return Boolean(cycle.startNotifiedAt) || Boolean(cycle.gateNotifiedAt) || now >= starts
  if (event === "reminder") return Boolean(cycle.lastReminderNotifiedAt)
  if (event === "end") return Boolean(cycle.endNotifiedAt) || now >= ends
  return false
}

export function latestReleasedCycleShareEvent(cycle: TournamentCycle, now = Date.now()): CycleShareEvent | null {
  // Gate is the Cycle 1 start announcement, so it outranks the start card once released.
  const order: CycleShareEvent[] = ["countdown", "countdown1", "start", "gate", "reminder", "end"]
  let latest: CycleShareEvent | null = null
  for (const event of order) {
    if (cycleShareEventReleased(cycle, event, now)) latest = event
  }
  return latest
}

export function resolvePublicCycleShareEvent(
  requested: CycleShareEvent,
  cycle: TournamentCycle,
  now: number,
  reviewOpen: boolean,
): CycleShareEvent | null {
  if (reviewOpen) return requested
  if (cycleShareEventReleased(cycle, requested, now)) return requested
  return latestReleasedCycleShareEvent(cycle, now)
}

export function cycleReviewHost(host: string | null | undefined): boolean {
  const value = (host || "").split(":")[0]?.toLowerCase() || ""
  if (value === "localhost" || value === "127.0.0.1") return true
  return value.endsWith(".vercel.app")
}

export function clipNotificationText(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : chars.slice(0, max - 1).join("") + "…"
}

export function fallbackTournamentPayload(now = Date.now()) {
  const cycle = pickCurrentCycle(seasonSchedule(), now)
  return {
    source: "builtin-fallback" as const,
    cycle,
    state: liveCycleState(cycle, now),
    countdown: timeRemaining(cycle, now),
    potDisplay: formatPotDisplay(cycle),
    payouts: computeTop3Payouts([], cycle),
    users: [] as CycleStanding[],
    totalUsers: 0,
  }
}

export const CYCLE_SHARE_BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
export const CYCLE_SHARE_STATIC_IMAGE_PATH = "/images/cycle-share.jpg"
export const CYCLE_SHARE_OG_PATH = "/share/cycle/og"
export const CYCLE_1_SHARE_IMAGES = {
  start: "/images/cycles/cycle-1-start.jpg",
  reminder: "/images/cycles/cycle-1-reminder.jpg",
  reminder2: "/images/cycles/cycle-1-reminder-2.jpg",
  end: "/images/cycles/cycle-1-end.jpg",
  countdown: "/images/cycles/cycle-1-countdown.jpg",
  countdown1: "/images/cycles/cycle-1-countdown-1day.jpg",
  gate: "/images/cycles/cycle-1-gate-opens.jpg",
} as const
export const CYCLE_SHARE_IMAGE_WIDTH = 1280
export const CYCLE_SHARE_IMAGE_HEIGHT = 720
export const CYCLE_1_ONE_OFF_IMAGE_WIDTH = 1200
export const CYCLE_1_ONE_OFF_IMAGE_HEIGHT = 630

export function cycleShareImageSize(cycleNumber: number, event: CycleShareEvent): { width: number; height: number } {
  if (clampCycleNumber(cycleNumber) === 1 && (event === "countdown" || event === "countdown1" || event === "gate")) {
    return { width: CYCLE_1_ONE_OFF_IMAGE_WIDTH, height: CYCLE_1_ONE_OFF_IMAGE_HEIGHT }
  }
  return { width: CYCLE_SHARE_IMAGE_WIDTH, height: CYCLE_SHARE_IMAGE_HEIGHT }
}

export function parseCycleShareEvent(value: unknown): CycleShareEvent {
  return value === "reminder" ||
    value === "end" ||
    value === "start" ||
    value === "countdown" ||
    value === "countdown1" ||
    value === "gate"
    ? value
    : "start"
}

export function cycleShareCopy(
  cycleNumber: number,
  event: CycleShareEvent,
  cycle?: Pick<TournamentCycle, "startsAt" | "endsAt" | "potLabel" | "potAmount" | "potToken">,
) {
  const n = clampCycleNumber(cycleNumber)
  const scheduled = seasonSchedule()[n - 1]
  const startsAt = cycle?.startsAt || scheduled?.startsAt || defaultCycle1().startsAt
  const endsAt = cycle?.endsAt || scheduled?.endsAt || defaultCycle1().endsAt
  const potDisplay = cycle ? formatPotDisplay({ ...(scheduled || defaultCycle1()), ...cycle, cycleNumber: n } as TournamentCycle) : null
  if (event === "end") return cycleEndNotification(n)
  if (event === "reminder") return cycleReminderNotification(n)
  if (event === "countdown") return cycleCountdownNotification(n, startsAt)
  if (event === "countdown1") return cycleCountdown1Notification(n, startsAt, potDisplay)
  if (event === "gate") return cycleGateNotification(n, { endsAt, potDisplay })
  return cycleStartNotification(n)
}

export function cycleSharePath(
  cycleNumber: number,
  event: CycleShareEvent = "start",
  art?: CycleShareArtVariant,
): string {
  const n = clampCycleNumber(cycleNumber)
  const variant = event === "reminder" && n === 1 && art ? `&art=${art}` : ""
  return `/share/cycle/${n}?event=${event}${variant}`
}

export function cycleShareUrl(
  cycleNumber: number,
  event: CycleShareEvent = "start",
  baseUrl = CYCLE_SHARE_BASE_URL,
  art?: CycleShareArtVariant,
): string {
  const resolved =
    event === "reminder"
      ? cycleReminderArtVariant(cycleNumber, { variant: art })
      : undefined
  return `${baseUrl.replace(/\/$/, "")}${cycleSharePath(cycleNumber, event, resolved)}`
}

export function cycleShareImagePath(
  cycleNumber: number,
  event: CycleShareEvent = "start",
  art?: unknown,
  now = Date.now(),
): string {
  const n = clampCycleNumber(cycleNumber)
  if (n === 1 && event === "reminder") {
    const variant = cycleReminderArtVariant(n, { variant: art, now })
    return variant === 2 ? CYCLE_1_SHARE_IMAGES.reminder2 : CYCLE_1_SHARE_IMAGES.reminder
  }
  if (n === 1 && event === "countdown") return CYCLE_1_SHARE_IMAGES.countdown
  if (n === 1 && event === "countdown1") return CYCLE_1_SHARE_IMAGES.countdown1
  if (n === 1 && event === "gate") return CYCLE_1_SHARE_IMAGES.gate
  if (n === 1) return event === "end" ? CYCLE_1_SHARE_IMAGES.end : CYCLE_1_SHARE_IMAGES.start
  const variant = event === "reminder" ? `&art=${cycleReminderArtVariant(n, { variant: art, now })}` : ""
  return `${CYCLE_SHARE_OG_PATH}?cycle=${n}&event=${event}${variant}`
}

export function cycleShareImageAlt(
  cycleNumber: number,
  event: CycleShareEvent,
  art?: unknown,
  now = Date.now(),
): string {
  const title = cycleShareTitle(cycleNumber, event)
  if (cycleNumber === 1 && event === "countdown") {
    return `${title} · Vintage Japanese risograph travel poster with a giant 3 in a golden sun above a rope-sealed torii, two moons, mountains, glowing rune stones, Taboshi leaf, hourglass, patience triangle, three Tobys, and CYCLE 1 · GI and 3 DAYS plaques`
  }
  if (cycleNumber === 1 && event === "countdown1") {
    return `${title} · 16-bit pixel boss gate: a dark stone torii at night with a cracked golden 1 glowing on sealed doors, a fraying shimenawa, one crescent moon, a stone hand holding the patience triangle, a Taboshi-leaf rune pillar, a CYCLE 1 · GI / 1 DAY plaque, and blue and gray Tobys climbing the stairs`
  }
  if (cycleNumber === 1 && event === "gate") {
    return `${title} · Papercut diorama with a CYCLE 1 · GI BEGINS banner, torii bursting open under 義, and four Tobys including one pink charging toward the arena`
  }
  if (cycleNumber === 1 && event === "start") {
    return `${title} · Shrine Bridge Charge with samurai Tobys racing an arched indigo shrine bridge toward a glowing golden circuit Taboshi leaf`
  }
  if (cycleNumber === 1 && event === "reminder") {
    const variant = cycleReminderArtVariant(cycleNumber, { variant: art, now })
    return variant === 2
      ? `${title} · War Drums and Banners with armored samurai Tobys around a golden Taboshi circuit-leaf sigil`
      : `${title} · Sumi-e ink and gold-leaf shinobi`
  }
  if (cycleNumber === 1 && event === "end") {
    return `${title} · Kano-school gold-leaf samurai folding screen`
  }
  return `${title} · BushidØ Toadz Tournament Cycles`
}

export function cycleShareImageUrl(
  cycleNumber: number,
  event: CycleShareEvent = "start",
  baseUrl = CYCLE_SHARE_BASE_URL,
  art?: unknown,
  now = Date.now(),
): string {
  return `${baseUrl.replace(/\/$/, "")}${cycleShareImagePath(cycleNumber, event, art, now)}`
}

export function cycleShareTitle(cycleNumber: number, event: CycleShareEvent): string {
  return cycleShareCopy(cycleNumber, event).title
}

export function cycleShareDescription(cycleNumber: number, event: CycleShareEvent): string {
  return cycleShareCopy(cycleNumber, event).body
}

type CycleShareSource = Pick<TournamentCycle, "startsAt" | "endsAt" | "potLabel" | "potAmount" | "potToken">

/** Full notification text for sharing: title, blank line, then the long body. */
export function cycleFullShareText(
  cycleNumber: number,
  event: CycleShareEvent,
  cycle?: CycleShareSource,
): string {
  const copy = cycleShareCopy(cycleNumber, event, cycle)
  return `${copy.title}\n\n${copy.body}`
}

export function cycleShareText(
  cycleNumber: number,
  event: CycleShareEvent,
  shareUrl?: string,
  cycle?: CycleShareSource,
): string {
  const text = cycleFullShareText(cycleNumber, event, cycle)
  return shareUrl ? `${text}\n\n${shareUrl}` : text
}

export function cycleCastText(cycleNumber: number, event: CycleShareEvent, cycle?: CycleShareSource): string {
  return cycleFullShareText(cycleNumber, event, cycle)
}

export function cycleCastComposeUrl(
  cycleNumber: number,
  event: CycleShareEvent,
  shareUrl: string,
  cycle?: CycleShareSource,
): string {
  const text = cycleCastText(cycleNumber, event, cycle)
  return `https://farcaster.xyz/~/compose?text=${encodeURIComponent(text)}&embeds[]=${encodeURIComponent(shareUrl)}`
}

/** Pre-filled X composer. Full text is the default; short keeps the existing 280-character line. */
export function cycleXIntentUrl(
  cycleNumber: number,
  event: CycleShareEvent,
  baseUrl = CYCLE_SHARE_BASE_URL,
  art?: CycleShareArtVariant,
  variant: "full" | "short" = "full",
  cycle?: CycleShareSource,
): string {
  const shareUrl = cycleShareUrl(cycleNumber, event, baseUrl, art)
  const text = variant === "short" ? cycleShareCopy(cycleNumber, event, cycle).xText : cycleFullShareText(cycleNumber, event, cycle)
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`
}

export function cycleShareEventForState(
  state: string,
  cycle?: TournamentCycle,
  now = Date.now(),
): CycleShareEvent {
  if (cycle) {
    const latest = latestReleasedCycleShareEvent(cycle, now)
    if (latest) return latest
  }
  if (state === "ended" || state === "finalized") return "end"
  if (state === "active") return "reminder"
  return "start"
}

export function cycleGenericShareCopy(cycleNumber: number): { title: string; body: string } {
  const name = cycleDisplayName(cycleNumber)
  return {
    title: name,
    body: `${name} is one of seven turns of the pond. Leap through Super Toby, stack points, and claim rune drips. The top three share the Toad Hoard.`,
  }
}
