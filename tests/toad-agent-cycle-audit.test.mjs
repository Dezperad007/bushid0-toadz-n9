import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { buildAgentPrompt } from "../lib/agent-prompt.ts"
import { buildAppGuide } from "../lib/app-guide.ts"
import { canonPromptBlock, EMOJI_RULES, searchCanon } from "../lib/lore-canon.ts"
import { GAME_PLAY_RULE_LINES } from "../lib/game-play-policy.ts"

const read = (p) => readFile(new URL("../" + p, import.meta.url), "utf8")

test("toad agent knows the Tournament Cycle schedule, prize, and Cycle board weights", () => {
  const prompt = buildAgentPrompt(canonPromptBlock(), EMOJI_RULES, buildAppGuide(GAME_PLAY_RULE_LINES))
  for (const re of [/seven weeks/, /three-day break/, /Dec 31, 2026, 7 PM ET/, /Feb 18, 2027, 7 PM ET/, /\$111\.11/, /or more if fate wills it/, /5x/, /0\.5x/, /0\.25x/, /cycleBoard/]) {
    assert.match(prompt, re)
  }
  const hit = searchCanon("Cycle 1 Toad Hoard")[0]
  assert.equal(hit.id, "tournament-cycles")
  assert.match(hit.fact, /\$111\.11/)
})

test("points and leaderboard tools include the Cycle board", async () => {
  const route = await read("app/api/toad-agent/route.ts")
  assert.match(route, /async function cycleBoardForAgent/)
  assert.match(route, /canonicalPointsFid\(identity\)/)
  const stats = route.slice(route.indexOf("getMyStats: tool("), route.indexOf("quoteSwap: tool("))
  assert.equal((stats.match(/cycleBoard: await cycleBoardForAgent\(0, cycleFid\)/g) || []).length, 3)
  const board = route.slice(route.indexOf("getLeaderboard: tool("), route.indexOf("searchLore: tool("))
  assert.match(board, /const cycleBoard = await cycleBoardForAgent\(n, cycleFid\)/)
  assert.match(board, /cycleBoard,\n/)
  const helper = route.slice(route.indexOf("async function cycleBoardForAgent"), route.indexOf("export async function POST"))
  assert.doesNotMatch(helper, /\.(insert|update|upsert|delete)\(/)
  const card = await read("components/agent/agent-cards.tsx")
  assert.match(card, /data\.cycleBoard/)
  assert.match(card, /Your Cycle rank/)
})

test("chat error bubble names sign-in, wallet, and oracle failures", async () => {
  const chat = await read("components/toad-agent-chat.tsx")
  assert.match(chat, /not verified for this Farcaster\|No verified wallet/)
  assert.match(chat, /Wallet address required\|Invalid wallet address/)
  assert.match(chat, /model_unavailable/)
  const route = await read("app/api/toad-agent/route.ts")
  assert.match(route, /model_unavailable: The toad cannot reach its oracle/)
  const re = /free tier|does not have access to this model/i
  assert.match("Free tier users do not have access to this model. Buy AI Gateway Credit", re)
})

test("getDailyLore stays inside the tools object", async () => {
  const route = await read("app/api/toad-agent/route.ts")
  const tools = route.indexOf("tools: {")
  const daily = route.indexOf("getDailyLore: tool(")
  const end = route.indexOf("stopWhen: stepCountIs(")
  assert.ok(tools > 0 && daily > tools && daily < end)
  for (const name of ["getTokenPrice", "getLeaderboard", "getRiddleHint", "explainTransaction"]) {
    const at = route.indexOf(name + ": tool(")
    assert.ok(at > tools && at < end, name + " should be a registered tool")
  }
})
