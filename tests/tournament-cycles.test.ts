import assert from "node:assert/strict"
import test from "node:test"
import {
  aggregateCycleStandings,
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
  assert.equal(rows[0].cyclePoints, 50)
  assert.equal(rows[0].dripCount, 1)
  assert.equal(rows[0].highScore, 800)
  assert.equal(rows[0].gamesPlayed, 1)
  assert.equal(rows[1].fid, 20)
  assert.equal(rows[1].cyclePoints, 25)
  assert.equal(rows[1].dripCount, 0)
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
    "/share/cycle/1?event=reminder&share=1&art=2",
  )
  assert.equal(
    cycleNotificationCopy("reminder", cycle1, startMs + 2 * week).targetPath,
    "/share/cycle/1?event=reminder&share=1&art=1",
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
    "The torii bursts open under the glowing 義. Cycle 1 Gi begins, and the Tobys charge toward the arena. Leap in Super Toby, gather true points, and claim the rune drips. Only the upright three shall share the Toad Hoard when these waters still.",
  )
  assert.equal(gate.targetPath, "/share/cycle/1?event=gate&share=1")
  assert.notEqual(gate.title, cycleStartNotification(1).title)
  assert.notEqual(gate.body, countdown.body)

  const countdown1 = cycleCountdown1Notification(1, cycle1.startsAt)
  assert.equal(countdown1.title, "One Moon Remains — Cycle 1 Gi Opens Tomorrow")
  assert.equal(
    countdown1.body,
    "A cracked golden 1 glows on the sealed stone doors, and light leaks through the seam. One crescent moon hangs over the night stairs while the fraying shimenawa holds. Cycle 1 Gi opens tomorrow, at Dec 31, 7 PM ET (00:00 UTC). Keep your leap righteous—the last watch before the gate is almost done.",
  )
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
