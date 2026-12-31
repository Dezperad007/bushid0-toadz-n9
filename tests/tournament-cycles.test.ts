import assert from "node:assert/strict"
import test from "node:test"
import { buildPushPayload } from "../lib/web-push-shared.ts"
import {
  aggregateCycleStandings,
  CYCLE_SCORE_WEIGHTS,
  cycleActivityWeight,
  computeTop3Payouts,
  cycleEndNotification,
  cycleNotificationCopy,
  cycleReminderNotification,
  cycleCountdownNotification,
  cycleCountdown1Notification,
  cycleGateNotification,
  cycleStartAlreadyAnnounced,
  cycleStartNotification,
  cycleDisplayName,
  cycleTitleFromStored,
  cycleVirtue,
  defaultCycle1,
  fallbackTournamentPayload,
  formatCycleDateRange,
  formatCycleStartLabel,
  formatPotDisplay,
  formatPotShare,
  inCycleWindow,
  liveCycleState,
  pickCurrentCycle,
  cycleReminderArtVariant,
  cycleShareDescription,
  cycleShareEventReleased,
  cycleShareImagePath,
  cycleXIntentLength,
  latestReleasedCycleShareEvent,
  resolvePublicCycleShareEvent,
  cycleReviewHost,
  seasonSchedule,
  selectCycleNotificationJob,
  selectCycleOneOffJob,
  timeRemaining,
  type CycleActivityRow,
  type CycleClaimRow,
  type CycleProfileRow,
  type TournamentCycle,
} from "../lib/tournament-cycles.ts"

const cycle1 = defaultCycle1(2027)

test("season schedule has 7 sequential cycles with 49-day windows and short gaps", () => {
  const cycles = seasonSchedule(2027)
  assert.equal(cycles.length, 7)
  assert.deepEqual(
    cycles.map((c) => c.cycleNumber),
    [1, 2, 3, 4, 5, 6, 7],
  )
  assert.equal(cycles[0].startsAt, "2027-01-01T00:00:00.000Z")
  assert.equal(cycles[0].endsAt, "2027-02-19T00:00:00.000Z")
  assert.deepEqual(
    cycles.map((c) => c.title),
    ["Cycle 1 Gi", "Cycle 2 Yu", "Cycle 3 Jin", "Cycle 4 Rei", "Cycle 5 Makoto", "Cycle 6 Meiyo", "Cycle 7 Chugi"],
  )
  assert.equal(cycleDisplayName(1), "Cycle 1 Gi")
  assert.equal(cycleVirtue(1).meaning, "Integrity / Rectitude")
  assert.equal(cycleTitleFromStored(1, "Cycle 1"), "Cycle 1 Gi")
  for (let i = 0; i < cycles.length; i++) {
    const start = Date.parse(cycles[i].startsAt)
    const end = Date.parse(cycles[i].endsAt)
    assert.equal(end - start, 49 * 24 * 60 * 60 * 1000)
    if (i > 0) {
      const gap = start - Date.parse(cycles[i - 1].endsAt)
      assert.equal(gap, 3 * 24 * 60 * 60 * 1000)
    }
  }
})

test("Cycle 1 live state, countdown, and window filtering", () => {
  assert.equal(liveCycleState(cycle1, Date.parse("2026-12-28T00:00:00.000Z")), "upcoming")
  assert.equal(liveCycleState(cycle1, Date.parse("2027-01-01T00:00:00.000Z")), "active")
  assert.equal(liveCycleState(cycle1, Date.parse("2027-02-18T23:59:59.000Z")), "active")
  assert.equal(liveCycleState(cycle1, Date.parse("2027-02-19T00:00:00.000Z")), "ended")
  const upcoming = timeRemaining(cycle1, Date.parse("2026-12-31T00:00:00.000Z"))
  assert.equal(upcoming.state, "upcoming")
  assert.equal(upcoming.days, 1)
  assert.equal(inCycleWindow("2026-12-31T23:59:59.000Z", cycle1), false)
  assert.equal(inCycleWindow("2027-01-01T00:00:00.000Z", cycle1), true)
  assert.equal(inCycleWindow("2027-02-18T12:00:00.000Z", cycle1), true)
  assert.equal(inCycleWindow("2027-02-19T00:00:00.000Z", cycle1), false)
  assert.equal(pickCurrentCycle(seasonSchedule(2027), Date.parse("2027-01-10T00:00:00.000Z")).cycleNumber, 1)
  assert.equal(formatCycleDateRange(cycle1), "Jan 1 – Feb 18 UTC")
  assert.equal(formatCycleStartLabel(cycle1.startsAt), "Dec 31, 7 PM ET (00:00 UTC)")
})

test("cycle standings sum windowed points and drips and fold linked fids", () => {
  const profiles: CycleProfileRow[] = [
    { fid: 10, is_primary: true, username: "primary", display_name: "Primary Toad" },
    { fid: 99, is_primary: false, linked_fid: 10, username: "wallet" },
    { fid: 20, is_primary: true, username: "other", display_name: "Other" },
  ]
  const activities: CycleActivityRow[] = [
    { fid: 10, activity_type: "game_score", points_earned: 40, created_at: "2027-01-02T00:00:00.000Z", metadata: { score: 800 } },
    { fid: 99, activity_type: "daily_login", points_earned: 10, created_at: "2027-01-03T00:00:00.000Z" },
    { fid: 10, activity_type: "game_score", points_earned: 5, created_at: "2026-12-20T00:00:00.000Z", metadata: { score: 9999 } },
    { fid: 20, activity_type: "market_refresh", points_earned: 25, created_at: "2027-01-04T00:00:00.000Z" },
    { fid: 10, activity_type: "game_session", points_earned: 0, created_at: "2027-01-02T00:00:00.000Z" },
  ]
  const claims: CycleClaimRow[] = [
    { fid: 99, claimed_at: "2027-01-05T00:00:00.000Z" },
    { fid: 20, claimed_at: "2027-03-01T00:00:00.000Z" },
  ]
  const rows = aggregateCycleStandings(activities, claims, profiles, cycle1)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].fid, 10)
  assert.equal(rows[0].cyclePoints, 210)
  assert.equal(rows[0].dripCount, 1)
  assert.equal(rows[0].highScore, 800)
  assert.equal(rows[0].gamesPlayed, 1)
  assert.equal(rows[1].fid, 20)
  assert.equal(rows[1].cyclePoints, 6)
  assert.equal(rows[1].dripCount, 0)
})

test("cycle score weights Super Toby, reveals, and shares without changing tie-break inputs", () => {
  assert.equal(CYCLE_SCORE_WEIGHTS.game, 5)
  assert.equal(CYCLE_SCORE_WEIGHTS.share, 0.5)
  assert.equal(CYCLE_SCORE_WEIGHTS.reveal, 0.25)
  assert.equal(CYCLE_SCORE_WEIGHTS.default, 1)
  assert.equal(cycleActivityWeight("game_score"), 5)
  assert.equal(cycleActivityWeight("market_refresh"), 0.25)
  assert.equal(cycleActivityWeight("app_share"), 0.5)
  assert.equal(cycleActivityWeight("claim_share"), 0.5)
  assert.equal(cycleActivityWeight("daily_login"), 1)
  assert.equal(cycleActivityWeight("make_good"), 1)
  assert.equal(cycleActivityWeight("weekly_reset"), 0)
  assert.equal(cycleActivityWeight("game_session"), 0)
  assert.equal(cycleActivityWeight("wallet_auth"), 0)

  const profiles: CycleProfileRow[] = [{ fid: 7, is_primary: true, display_name: "Weighed" }]
  const rows = aggregateCycleStandings(
    [
      { fid: 7, activity_type: "game_score", points_earned: 10, created_at: "2027-01-02T00:00:00.000Z", metadata: { score: 50 } },
      { fid: 7, activity_type: "market_refresh", points_earned: 100, created_at: "2027-01-02T01:00:00.000Z" },
      { fid: 7, activity_type: "app_share", points_earned: 100, created_at: "2027-01-02T02:00:00.000Z" },
      { fid: 7, activity_type: "claim_share", points_earned: 75, created_at: "2027-01-02T03:00:00.000Z" },
      { fid: 7, activity_type: "daily_login", points_earned: 25, created_at: "2027-01-02T04:00:00.000Z" },
      { fid: 7, activity_type: "game_session", points_earned: 0, created_at: "2027-01-02T05:00:00.000Z" },
    ],
    [],
    profiles,
    cycle1,
  )
  // 10*5 + 100*0.25 + 100*0.5 + 75*0.5 + 25 = 50 + 25 + 50 + 37.5 + 25 = 187.5 -> 188
  assert.equal(rows[0].cyclePoints, 188)
  assert.equal(rows[0].highScore, 50)
})

test("tie-break uses drips, then Super Toby high score, then earliest event", () => {
  const profiles: CycleProfileRow[] = [
    { fid: 1, is_primary: true, display_name: "A" },
    { fid: 2, is_primary: true, display_name: "B" },
    { fid: 3, is_primary: true, display_name: "C" },
  ]
  const activities: CycleActivityRow[] = [
    { fid: 1, activity_type: "game_score", points_earned: 10, created_at: "2027-01-04T00:00:00.000Z", metadata: { score: 100 } },
    { fid: 2, activity_type: "game_score", points_earned: 10, created_at: "2027-01-03T00:00:00.000Z", metadata: { score: 100 } },
    { fid: 3, activity_type: "game_score", points_earned: 10, created_at: "2027-01-02T00:00:00.000Z", metadata: { score: 400 } },
  ]
  const claims: CycleClaimRow[] = [{ fid: 2, claimed_at: "2027-01-03T01:00:00.000Z" }]
  const rows = aggregateCycleStandings(activities, claims, profiles, cycle1)
  assert.deepEqual(
    rows.map((r) => r.fid),
    [2, 3, 1],
  )
})

test("top 3 payout math is 50/30/20 and pot display falls back to TBD", () => {
  const standings = aggregateCycleStandings(
    [
      { fid: 1, activity_type: "daily_login", points_earned: 30, created_at: "2027-01-02T00:00:00.000Z" },
      { fid: 2, activity_type: "daily_login", points_earned: 20, created_at: "2027-01-02T00:00:00.000Z" },
      { fid: 3, activity_type: "daily_login", points_earned: 10, created_at: "2027-01-02T00:00:00.000Z" },
    ],
    [],
    [
      { fid: 1, display_name: "One" },
      { fid: 2, display_name: "Two" },
      { fid: 3, display_name: "Three" },
    ],
    cycle1,
  )
  const withPot: TournamentCycle = { ...cycle1, potAmount: 1000, potToken: "TOBY", potLabel: "1000 TOBY" }
  const payouts = computeTop3Payouts(standings, withPot)
  assert.deepEqual(
    payouts.map((p) => [p.rank, p.sharePct, p.payoutAmount, p.fid]),
    [
      [1, 50, 500, 1],
      [2, 30, 300, 2],
      [3, 20, 200, 3],
    ],
  )
  assert.equal(formatPotShare(50, 1000, "TOBY"), "500 TOBY (50%)")
  assert.equal(formatPotShare(50, null, null), "50% of the Toad Hoard")
  assert.equal(formatPotDisplay(cycle1), "TBD")
  assert.equal(formatPotDisplay(withPot), "1000 TOBY")
  assert.equal(formatPotShare(50, 111.11, "USD"), "$55.55 (50%)")
  assert.equal(formatPotShare(30, 111.11, "USD"), "$33.33 (30%)")
  assert.equal(formatPotShare(20, 111.11, "usd"), "$22.22 (20%)")
  assert.equal(formatPotShare(50, 10, "TOBY"), "5 TOBY (50%)")
  assert.equal(formatPotShare(33, 1, "TOBY"), "0.33 TOBY (33%)")
  assert.equal(formatPotDisplay({ ...cycle1, potLabel: "$111.11", potAmount: 111.11, potToken: "USD" }), "$111.11")
  assert.equal(formatPotDisplay({ ...cycle1, potLabel: "TBD", potAmount: 111.11, potToken: "USD" }), "$111.11")
})

test("built-in fallback never throws and still describes Cycle 1", () => {
  const payload = fallbackTournamentPayload(Date.parse("2026-12-28T00:00:00.000Z"))
  assert.equal(payload.source, "builtin-fallback")
  assert.equal(payload.cycle.cycleNumber, 1)
  assert.equal(payload.cycle.title, "Cycle 1 Gi")
  assert.equal(payload.potDisplay, "TBD")
  assert.equal(payload.payouts[0].sharePct, 50)
  assert.equal(payload.users.length, 0)
})

test("cycle start, end, and weekly reminder copy uses the drafted Toad God lore", () => {
  const start1 = cycleStartNotification(1)
  assert.equal(start1.title, "The Mist Parts — Cycle 1 Gi Begins")
  assert.equal(
    start1.body,
    "The first of seven turns of the pond has awakened. Leap through Super Toby, gather your points, and draw from the rune drips—only three shall rise to claim the Toad Hoard when the waters still.",
  )
  const start3 = cycleStartNotification(3)
  assert.equal(start3.title, "The Mist Parts — Cycle 3 Jin Begins")
  assert.match(start3.body, /^Turn 3 of seven/)
  const end = cycleEndNotification(1)
  assert.equal(end.title, "The Waters Still — Cycle 1 Gi Is Sealed")
  assert.equal(
    end.body,
    "The Toad God has weighed every leap, point, and rune drip. Cycle 1 Gi closes now, and the Toad Hoard divides 50/30/20 among the top three. Rest beneath the willow—the next cycle stirs soon.",
  )
  const reminder = cycleReminderNotification(1)
  assert.equal(reminder.title, "The Pond Ripples — Cycle 1 Gi Rolls On")
  assert.equal(
    reminder.body,
    "Another week drifts beneath the mist. Keep leaping in Super Toby, stacking points, and claiming rune drips—only the top three will share the Toad Hoard when Cycle 1 Gi seals.",
  )
  assert.equal(start1.targetPath, "/share/cycle/1?event=start&share=1")
  assert.match(reminder.targetPath, /^\/share\/cycle\/1\?event=reminder&share=1&art=[12]$/)
  assert.equal(end.targetPath, "/share/cycle/1?event=end&share=1")
  const startMs = Date.parse(cycle1.startsAt)
  const week = 7 * 24 * 60 * 60 * 1000
  assert.equal(
    cycleNotificationCopy("reminder", cycle1, startMs + week).targetPath,
    "/share/cycle/1?event=reminder&share=1&art=1",
  )
  assert.equal(
    cycleNotificationCopy("reminder", cycle1, startMs + 2 * week).targetPath,
    "/share/cycle/1?event=reminder&share=1&art=2",
  )
})

test("notification trigger selection is idempotent and keeps weekly reminders off start/end", () => {
  const start = Date.parse(cycle1.startsAt)
  const end = Date.parse(cycle1.endsAt)
  const day = 24 * 60 * 60 * 1000

  assert.equal(selectCycleNotificationJob(cycle1, start - 1000), null)
  assert.equal(selectCycleNotificationJob(cycle1, start), "start")

  const started: TournamentCycle = { ...cycle1, startNotifiedAt: cycle1.startsAt }
  assert.equal(selectCycleNotificationJob(started, start + 1000), null)
  assert.equal(selectCycleNotificationJob(started, start + 7 * day - 1000), null)
  assert.equal(selectCycleNotificationJob(started, start + 7 * day), "reminder")

  const reminded: TournamentCycle = {
    ...started,
    lastReminderNotifiedAt: new Date(start + 7 * day).toISOString(),
  }
  assert.equal(selectCycleNotificationJob(reminded, start + 13 * day), null)
  assert.equal(selectCycleNotificationJob(reminded, start + 14 * day), "reminder")

  const nearEnd: TournamentCycle = { ...started, lastReminderNotifiedAt: new Date(end - 10 * day).toISOString() }
  assert.equal(selectCycleNotificationJob(nearEnd, end - day + 1000), null)
  assert.equal(selectCycleNotificationJob(nearEnd, end - day - 1000), "reminder")

  assert.equal(selectCycleNotificationJob(started, end), "end")
  const sealed: TournamentCycle = { ...started, endNotifiedAt: cycle1.endsAt }
  assert.equal(selectCycleNotificationJob(sealed, end + day), null)

  const missedStart: TournamentCycle = { ...cycle1 }
  assert.equal(selectCycleNotificationJob(missedStart, end + 1000), "start")
})

test("Cycle 1 Gi countdown and gate copy is distinct Toad God lore with the start time", () => {
  const countdown = cycleCountdownNotification(1, cycle1.startsAt)
  assert.equal(countdown.title, "3 Days Remain — Cycle 1 Gi Draws Near")
  assert.equal(
    countdown.body,
    "The third sun rises over the rope-sealed torii. Two moons keep watch while three Tobys wait by the pond. Cycle 1 Gi opens in 3 days, at Dec 31, 7 PM ET (00:00 UTC). The hourglass turns—keep your leap righteous, for the gate of 義 is near.",
  )
  assert.match(countdown.body, /3 days/)
  assert.match(countdown.body, /Dec 31, 7 PM ET \(00:00 UTC\)/)
  assert.doesNotMatch(countdown.body, /2027-01-01|T00:00:00/)
  assert.equal(countdown.targetPath, "/share/cycle/1?event=countdown&share=1")
  assert.doesNotMatch(countdown.title, /Mist Parts|Pond Ripples|Waters Still/)

  const gate = cycleGateNotification(1)
  assert.equal(gate.title, "Cycle 1 Gi Begins — The Gate of 義 Opens")
  assert.equal(
    gate.body,
    "The silence is broken. Cycle 1 Gi has begun, and for seven weeks the pond will remember every leap. Super Toby points count the most on the Cycle leaderboard, with shares and daily reveals adding to your climb. When the cycle ends Feb 18, 7 PM ET, the top 3 split the $111.11 Toad Hoard, or more if fate wills it. 義 means righteousness. Leap true, and let the Toad God judge the rest.",
  )
  assert.equal(gate.shortBody, "The seven-week tournament is open. Play Super Toby and climb. The top 3 split the Toad Hoard.")
  assert.equal(gate.targetPath, "/share/cycle/1?event=gate&share=1")
  assert.notEqual(gate.title, cycleStartNotification(1).title)
  assert.notEqual(gate.body, countdown.body)
  assert.doesNotMatch(gate.body, /torii bursts|Tobys charge|cracked golden/)

  const countdown1 = cycleCountdown1Notification(1, cycle1.startsAt)
  assert.equal(countdown1.title, "One Moon Remains — Cycle 1 Gi Opens Tomorrow")
  assert.equal(
    countdown1.body,
    "The pond has gone quiet, and the old toads know why. Tomorrow the first of seven cycles awakens: Cycle 1 Gi, a seven-week tournament on the Cycle leaderboard. Every toad starts from zero. Play Super Toby, reveal daily and share to climb, and when the cycle closes, the top 3 split the $111.11 Toad Hoard, or more if fate wills it. It begins Dec 31, 7 PM ET (00:00 UTC). Rest now, for the righteous leap first.",
  )
  assert.equal(countdown1.shortBody, "Seven weeks. One Toad Hoard. Cycle 1 Gi opens tomorrow, Dec 31, 7 PM ET (00:00 UTC).")
  assert.equal(countdown1.targetPath, "/share/cycle/1?event=countdown1&share=1")
  assert.notEqual(countdown1.body, countdown.body)
  assert.notEqual(countdown1.body, gate.body)
  assert.doesNotMatch(countdown1.body, /2027-01-01|T00:00:00/)
})

test("one-off countdown and gate sends are idempotent, and gate satisfies the Cycle 1 start ping", () => {
  const start = Date.parse(cycle1.startsAt)
  const tonight = Date.parse("2026-12-29T01:40:00.000Z")
  const nextMorning = Date.parse("2027-01-01T15:00:00.000Z")

  assert.equal(selectCycleOneOffJob(cycle1, "countdown", tonight), "countdown")
  assert.equal(selectCycleOneOffJob(cycle1, "countdown1", tonight), "countdown1")
  assert.equal(selectCycleOneOffJob(cycle1, "gate", tonight), null)
  assert.equal(selectCycleNotificationJob(cycle1, tonight), null)

  const counted: TournamentCycle = { ...cycle1, countdownNotifiedAt: new Date(tonight).toISOString() }
  assert.equal(selectCycleOneOffJob(counted, "countdown", tonight + 1000), null)
  const oneDay = Date.parse("2026-12-31T00:00:00.000Z")
  assert.equal(selectCycleOneOffJob(counted, "countdown1", oneDay), "countdown1")
  const counted1: TournamentCycle = { ...counted, countdown1NotifiedAt: new Date(oneDay).toISOString() }
  assert.equal(selectCycleOneOffJob(counted1, "countdown1", oneDay + 1000), null)
  assert.equal(selectCycleOneOffJob(counted1, "countdown1", start), null)
  assert.equal(selectCycleOneOffJob(counted, "gate", start), "gate")

  const gated: TournamentCycle = {
    ...counted,
    gateNotifiedAt: cycle1.startsAt,
    startNotifiedAt: cycle1.startsAt,
  }
  assert.equal(selectCycleOneOffJob(gated, "gate", start + 1000), null)
  assert.equal(cycleStartAlreadyAnnounced(gated), true)
  assert.equal(selectCycleNotificationJob(gated, nextMorning), null)
  assert.equal(selectCycleNotificationJob({ ...cycle1, gateNotifiedAt: cycle1.startsAt }, nextMorning), null)
  assert.equal(selectCycleNotificationJob(cycle1, nextMorning), "start")
})

test("weekly reminders anchor to cycle start, use week-1 Sumi-e, and keep singular day wording", () => {
  const start = Date.parse(cycle1.startsAt)
  const day = 24 * 60 * 60 * 1000
  const started: TournamentCycle = { ...cycle1, startNotifiedAt: cycle1.startsAt }
  const lateStamp: TournamentCycle = {
    ...started,
    lastReminderNotifiedAt: new Date(start + 7 * day + 15 * 60 * 60 * 1000).toISOString(),
  }
  assert.equal(selectCycleNotificationJob(lateStamp, start + 14 * day), "reminder")
  assert.equal(cycleReminderArtVariant(1, { now: start + 7 * day, startsAt: cycle1.startsAt }), 1)
  assert.equal(cycleReminderArtVariant(1, { now: start + 14 * day, startsAt: cycle1.startsAt }), 2)
  assert.match(cycleReminderNotification(1, { daysRemaining: 1 }).body, /1 day remains/)
  assert.doesNotMatch(cycleReminderNotification(1, { daysRemaining: 1 }).body, /1 day remain\./)
  assert.match(cycleReminderNotification(1, { daysRemaining: 2 }).body, /2 days remain/)
  const end = Date.parse(cycle1.endsAt)
  assert.equal(selectCycleNotificationJob(started, end - day + 1000), null)
})

test("production share events stay hidden until stamped or their natural time", () => {
  const tonight = Date.parse("2026-12-29T04:00:00.000Z")
  const releasedCountdown: TournamentCycle = { ...cycle1, countdownNotifiedAt: new Date(tonight).toISOString() }
  assert.equal(cycleShareEventReleased(cycle1, "countdown", tonight), false)
  assert.equal(cycleShareEventReleased(releasedCountdown, "countdown", tonight), true)
  assert.equal(cycleShareEventReleased(releasedCountdown, "countdown1", tonight), false)
  assert.equal(resolvePublicCycleShareEvent("countdown1", releasedCountdown, tonight, false), "countdown")
  assert.equal(resolvePublicCycleShareEvent("countdown1", releasedCountdown, tonight, true), "countdown1")
  assert.equal(latestReleasedCycleShareEvent(releasedCountdown, tonight), "countdown")
  assert.equal(cycleShareEventReleased(cycle1, "gate", Date.parse(cycle1.startsAt)), true)
  assert.equal(cycleShareEventReleased(cycle1, "end", Date.parse(cycle1.endsAt)), true)
  assert.equal(cycleShareEventReleased(cycle1, "reminder", Date.parse(cycle1.startsAt) + 8 * 24 * 60 * 60 * 1000), false)
  assert.equal(cycleReviewHost("bushidotoadz.world"), false)
  assert.equal(cycleReviewHost("bushido.vercel.app"), true)
  assert.equal(cycleReviewHost("localhost:3000"), true)
})

test("gate share falls back before release and switches to gate once the gate is released", () => {
  const before = Date.parse("2026-12-31T20:00:00.000Z")
  const afterStamp = Date.parse("2027-01-01T00:00:30.000Z")
  const countdown1Released: TournamentCycle = {
    ...cycle1,
    countdownNotifiedAt: "2026-12-29T04:43:41.419Z",
    countdown1NotifiedAt: "2026-12-31T00:00:28.172Z",
  }
  assert.equal(resolvePublicCycleShareEvent("gate", countdown1Released, before, false), "countdown1")
  assert.equal(cycleShareImagePath(1, "countdown1"), "/images/cycles/cycle-1-countdown-1day.jpg")

  const gated: TournamentCycle = { ...countdown1Released, gateNotifiedAt: "2027-01-01T00:00:05.000Z" }
  assert.equal(resolvePublicCycleShareEvent("gate", gated, afterStamp, false), "gate")
  assert.equal(latestReleasedCycleShareEvent(gated, afterStamp), "gate")
  assert.equal(cycleShareImagePath(1, "gate"), "/images/cycles/cycle-1-gate-opens.jpg")
  assert.match(cycleShareDescription(1, "gate"), /silence is broken/)
  assert.equal(resolvePublicCycleShareEvent("gate", countdown1Released, Date.parse(cycle1.startsAt), false), "gate")
})

test("gap after a cycle ends keeps that cycle current until the next start", () => {
  const cycles = seasonSchedule(2027)
  const gap = Date.parse(cycles[0].endsAt) + 24 * 60 * 60 * 1000
  assert.equal(pickCurrentCycle(cycles, gap).cycleNumber, 1)
  assert.equal(pickCurrentCycle(cycles, Date.parse(cycles[1].startsAt)).cycleNumber, 2)
})

test("short Farcaster and X copy stays inside channel limits", () => {
  for (const event of ["start", "countdown", "countdown1", "gate", "reminder", "end"] as const) {
    const copy = cycleNotificationCopy(event, cycle1, Date.parse(cycle1.startsAt) + 7 * 24 * 60 * 60 * 1000)
    assert.ok(copy.shortTitle.length <= 32, copy.shortTitle)
    assert.ok(copy.shortBody.length <= 128, copy.shortBody)
    assert.doesNotMatch(copy.shortTitle, /…/)
    assert.doesNotMatch(copy.shortBody, /…/)
    assert.ok(cycleXIntentLength(copy.xText) <= 280, `${event} ${cycleXIntentLength(copy.xText)}`)
    assert.ok(copy.castText.length <= 320, copy.castText)
  }
  assert.equal(
    cycleCountdown1Notification(1, cycle1.startsAt).shortBody,
    "Seven weeks. One Toad Hoard. Cycle 1 Gi opens tomorrow, Dec 31, 7 PM ET (00:00 UTC).",
  )
  assert.ok(cycleCountdown1Notification(1, cycle1.startsAt).shortBody.length <= 128)
  assert.ok(cycleGateNotification(1).shortBody.length <= 128)
})

test("later cycle countdown1 and gate copy does not reuse Cycle 1 dates, pot, or 義", () => {
  const cycle2 = seasonSchedule(2027)[1]
  const countdown1 = cycleCountdown1Notification(2, cycle2.startsAt, "$50")
  const gate = cycleGateNotification(2, { endsAt: cycle2.endsAt, potDisplay: "$50" })
  for (const copy of [countdown1, gate]) {
    assert.doesNotMatch(copy.body, /\$111\.11|Dec 31|Feb 18|Cycle 1 Gi|義/)
    assert.doesNotMatch(copy.shortBody, /\$111\.11|Dec 31|Cycle 1 Gi|義/)
    assert.match(copy.body, /Cycle 2 Yu/)
  }
  assert.match(countdown1.body, /\$50/)
  assert.match(gate.body, /\$50/)
})

test("Cycle 1 countdown1 and gate payloads stay under web push and Telegram limits", () => {
  for (const event of ["countdown1", "gate"] as const) {
    const copy = cycleNotificationCopy(event, cycle1)
    const payload = buildPushPayload({
      title: copy.title,
      body: copy.body,
      url: `https://bushidotoadz.world${copy.targetPath}`,
      tag: "bt-cycle-test",
    })
    assert.ok(Buffer.byteLength(payload, "utf8") < 4096, `${event} push payload ${Buffer.byteLength(payload, "utf8")}`)
    const caption = `<b>${copy.title}</b>\n\n${copy.body}`
    assert.ok(Array.from(caption).length <= 1024, `${event} telegram caption ${Array.from(caption).length}`)
    assert.match(caption, new RegExp(copy.body.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
  }
})
