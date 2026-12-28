import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import {
  GAME_PLAY_RULES,
  clampPlayDelta,
  isCompletedRun,
  parseGameScore,
  pointsAfterDailyCap,
  pointsForRun,
  sessionIsOpen,
} from "../lib/game-play-policy.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

test("parseGameScore accepts whole scores inside the cap and rejects junk", () => {
  assert.deepEqual(parseGameScore({ score: 0, treasures: 0 }), { score: 0, treasures: 0 })
  assert.deepEqual(parseGameScore({ score: 154352, treasures: 93 }), { score: 154352, treasures: 93 })
  assert.equal("error" in parseGameScore({ score: -1 }), true)
  assert.equal("error" in parseGameScore({ score: 12.5 }), true)
  assert.equal("error" in parseGameScore({ score: GAME_PLAY_RULES.maxScore + 1 }), true)
  assert.equal("error" in parseGameScore({ score: 10, treasures: 251 }), true)
  assert.equal("error" in parseGameScore({ score: "nope" }), true)
})

test("a run must last 15 seconds and stay inside the session window", () => {
  const now = Date.parse("2026-12-20T12:00:00.000Z")
  assert.equal(sessionIsOpen(now - 14_000, now), false)
  assert.equal(sessionIsOpen(now - 15_000, now), true)
  assert.equal(sessionIsOpen(now - 45 * 60_000, now), true)
  assert.equal(sessionIsOpen(now - 45 * 60_000 - 1000, now), false)
})

test("completed runs need real play, not an instant zero", () => {
  assert.equal(isCompletedRun({ score: 0, treasures: 0 }, 20), false)
  assert.equal(isCompletedRun({ score: 0, treasures: 0 }, 45), true)
  assert.equal(isCompletedRun({ score: 12, treasures: 0 }, 15), true)
  assert.equal(isCompletedRun({ score: 12, treasures: 0 }, 10), false)
})

test("points scale with score and treasures, then stop at the per-run caps", () => {
  assert.equal(pointsForRun({ score: 0, treasures: 40 }), 0)
  assert.equal(pointsForRun({ score: 1, treasures: 0 }), 15)
  assert.equal(pointsForRun({ score: 10_000, treasures: 40 }), 15 + 10 + 4)
  assert.equal(pointsForRun({ score: 80_000, treasures: 200 }), 15 + 40 + 10)
})

test("daily cap and play-time delta cannot be bypassed with a large client number", () => {
  assert.equal(pointsAfterDailyCap(140, 29), 10)
  assert.equal(pointsAfterDailyCap(150, 15), 0)
  assert.equal(clampPlayDelta(15), 15)
  assert.equal(clampPlayDelta(10_000), GAME_PLAY_RULES.maxPlayDeltaSeconds)
  assert.equal(clampPlayDelta(-4), 0)
})

test("game-stats awards points only after a server session and never trusts body identity", async () => {
  const src = await read("app/api/game-stats/route.ts")
  assert.match(src, /resolvePointsFid/)
  assert.match(src, /action === "start"/)
  assert.match(src, /game_session/)
  assert.match(src, /pointsForRun/)
  assert.match(src, /addPoints/)
  assert.match(src, /available_points/)
  assert.doesNotMatch(src, /body\.fid/)
  assert.doesNotMatch(src, /body\.walletAddress/)
})

test("the game page starts a session and keeps the preview behind the play button", async () => {
  const src = await read("app/game/page.tsx")
  assert.match(src, /supertoby-toadgods-lore-trailer-20261224\.mp4/)
  assert.match(src, /supertoby-toadgods-lore-poster-20261224\.jpg/)
  assert.match(src, /parseRemixScoreMessage/)
  assert.match(src, /\/api\/super-toby-frame/)
  assert.match(src, /isAuthenticated/)
  assert.match(src, /identityLoading/)
  assert.match(src, /sessionIdRef.current/)
  assert.match(src, /pendingScoreRef/)
  assert.match(src, /playsInline/)
  assert.match(src, /action: "start"/)
  assert.match(src, /Play SuperToby/)
  assert.match(src, /Tap to start the full game/)
  assert.doesNotMatch(src, /preview · tap to start/)
  assert.doesNotMatch(src, /Play SuperToby Now/)
  assert.match(src, /claimable points/)
  assert.match(src, /All unclaimed points/)
  assert.match(src, /Today&apos;s game points/)
  assert.doesNotMatch(src, /Claimable now/)
  assert.doesNotMatch(src, /Game points today/)
  assert.doesNotMatch(src, /supertoby-gameplay-preview-animation-with-jumping-/)
  assert.doesNotMatch(src, /claimable drips|claimed as drips/)
  assert.doesNotMatch(src, /Coming soon/)
  assert.doesNotMatch(src, /🎯|💎|🏆|⚡|🌀|🟦|💫/)
})
