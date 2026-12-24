import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import {
  extractGameFrameUrl,
  isAllowedGameFrameUrl,
  isRemixMessageOrigin,
  isRemixReadyMessage,
  parseRemixScoreMessage,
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

test("the game page hosts the Remix frame and answers the SDK handshake", async () => {
  const src = await read("app/game/page.tsx")
  assert.match(src, /remixGameInfoMessage/)
  assert.match(src, /remixPlayAgainMessage/)
  assert.match(src, /isRemixReadyMessage/)
  assert.match(src, /Connect wallet/)
  const route = await read("app/api/super-toby-frame/route.ts")
  assert.match(route, /extractGameFrameUrl/)
  assert.match(route, /REMIX_EMBED_URL/)
})
