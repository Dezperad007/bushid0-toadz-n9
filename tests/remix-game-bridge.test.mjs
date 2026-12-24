import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import {
  acceptRunScoreReport,
  createRunScoreGate,
  extractGameFrameUrl,
  isAllowedGameFrameUrl,
  isRemixMessageOrigin,
  isRemixReadyMessage,
  mergePendingScore,
  parseRemixScoreMessage,
  resetRunScoreGate,
} from "../lib/remix-game-bridge.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

test("Remix origins include the embed host and the nested game frame", () => {
  assert.equal(isRemixMessageOrigin("https://remix.gg"), true)
  assert.equal(isRemixMessageOrigin("https://h-abc.games.remix.gg"), true)
  assert.equal(isRemixMessageOrigin("https://evil.example"), false)
  assert.equal(isRemixMessageOrigin("https://remix.gg.evil.example"), false)
})

test("the public embed document yields the current playable frame URL", () => {
  const html = `srcUrl%22%3A%22https%3A%2F%2Fh-abc.games.remix.gg%2Fversions%2F123a6d14-280a-4ee0-872f-42a344fa2544%3Fv%3D0.2.3%26isolation%3Dorigin-1%26doc%3DgDN1msMuUq801hKJ%22%2C%22sandbox%22`
  const url = extractGameFrameUrl(html)
  assert.equal(
    url,
    "https://h-abc.games.remix.gg/versions/123a6d14-280a-4ee0-872f-42a344fa2544?v=0.2.3&isolation=origin-1&doc=gDN1msMuUq801hKJ",
  )
  assert.equal(isAllowedGameFrameUrl(url), true)
  assert.equal(extractGameFrameUrl("<html></html>"), null)
  assert.equal(isAllowedGameFrameUrl("https://evil.example/game"), false)
})

test("SDK game_over envelopes and legacy score payloads both parse", () => {
  assert.deepEqual(
    parseRemixScoreMessage({
      type: "game_event",
      event: { type: "game_over", data: { score: 1050 } },
    }),
    { score: 1050, treasures: 0, eventType: "game_over" },
  )
  assert.deepEqual(
    parseRemixScoreMessage({ type: "supertoby_score", score: 18238, treasures: 80 }),
    { score: 18238, treasures: 80, eventType: "supertoby_score" },
  )
  assert.deepEqual(
    parseRemixScoreMessage(JSON.stringify({ type: "game_over", data: { score: 790, treasures: 4 } })),
    { score: 790, treasures: 4, eventType: "game_over" },
  )
  assert.equal(parseRemixScoreMessage({ type: "game_event", event: { type: "haptic_feedback" } }), null)
  assert.deepEqual(
    parseRemixScoreMessage({ type: "game_event", event: { type: "save_score", data: { score: 12 } } }),
    { score: 12, treasures: 0, eventType: "save_score" },
  )
  assert.equal(isRemixReadyMessage({ type: "game_event", event: { type: "ready" } }), true)
})

const SUPERTOBY_SCORE = { type: "supertoby_score", score: 166, treasures: 4 }
const GAME_OVER = { type: "game_event", event: { type: "game_over", data: { score: 166 } } }

function playBackToBack(gate, first, second) {
  const a = parseRemixScoreMessage(first)
  const b = parseRemixScoreMessage(second)
  const firstDecision = acceptRunScoreReport(gate, a)
  const secondDecision = acceptRunScoreReport(gate, b)
  return { firstDecision, secondDecision }
}

test("a signed-in run submits the back-to-back pair once and keeps treasures", () => {
  const gate = createRunScoreGate()
  const submissions = []
  for (const payload of [SUPERTOBY_SCORE, GAME_OVER]) {
    const decision = acceptRunScoreReport(gate, parseRemixScoreMessage(payload))
    if (!decision.duplicate) submissions.push(decision.report)
    else submissions[0] = decision.report
  }
  assert.equal(submissions.length, 1)
  assert.deepEqual(
    { score: submissions[0].score, treasures: submissions[0].treasures },
    { score: 166, treasures: 4 },
  )
})

test("a signed-out pending score keeps treasures when game_over follows supertoby_score", () => {
  const gate = createRunScoreGate()
  let pending = null
  const { firstDecision, secondDecision } = playBackToBack(gate, SUPERTOBY_SCORE, GAME_OVER)
  pending = mergePendingScore(pending, firstDecision.report)
  if (secondDecision.duplicate) pending = mergePendingScore(pending, secondDecision.report)
  assert.equal(firstDecision.duplicate, false)
  assert.equal(secondDecision.duplicate, true)
  assert.deepEqual(pending, { score: 166, treasures: 4 })
  assert.deepEqual(mergePendingScore({ score: 166, treasures: 4 }, { score: 166, treasures: 0 }), {
    score: 166,
    treasures: 4,
  })
})

test("game_over first still picks up treasures from the following supertoby_score", () => {
  const gate = createRunScoreGate()
  const { firstDecision, secondDecision } = playBackToBack(gate, GAME_OVER, SUPERTOBY_SCORE)
  assert.equal(firstDecision.duplicate, false)
  assert.equal(secondDecision.duplicate, true)
  assert.deepEqual(
    { score: secondDecision.report.score, treasures: secondDecision.report.treasures },
    { score: 166, treasures: 4 },
  )
})

test("Play Again resets the per-run guard so the next run can record", () => {
  const gate = createRunScoreGate()
  const firstRun = playBackToBack(gate, SUPERTOBY_SCORE, GAME_OVER)
  assert.equal(firstRun.secondDecision.duplicate, true)
  resetRunScoreGate(gate)
  const next = acceptRunScoreReport(gate, parseRemixScoreMessage({ type: "supertoby_score", score: 541, treasures: 2 }))
  assert.equal(next.duplicate, false)
  assert.deepEqual({ score: next.report.score, treasures: next.report.treasures }, { score: 541, treasures: 2 })
  const nextDup = acceptRunScoreReport(
    gate,
    parseRemixScoreMessage({ type: "game_event", event: { type: "game_over", data: { score: 541 } } }),
  )
  assert.equal(nextDup.duplicate, true)
  assert.equal(nextDup.report.treasures, 2)
})

test("the game page hosts the Remix frame and answers the SDK handshake", async () => {
  const src = await read("app/game/page.tsx")
  assert.match(src, /remixGameInfoMessage/)
  assert.match(src, /remixPlayAgainMessage/)
  assert.match(src, /isRemixReadyMessage/)
  assert.match(src, /acceptRunScoreReport/)
  assert.match(src, /resetRunScoreGate/)
  assert.match(src, /mergePendingScore/)
  assert.match(src, /Connect wallet/)
  const route = await read("app/api/super-toby-frame/route.ts")
  assert.match(route, /extractGameFrameUrl/)
  assert.match(route, /REMIX_EMBED_URL/)
})
