import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { CLIENT_AWARDABLE_ACTIVITIES, isClientAwardableActivity } from "../lib/points-activity-policy.ts"
import { MAX_SLIPPAGE_BPS, WARN_SLIPPAGE_BPS, agentSlippageBps } from "../lib/swap-limits.ts"
import { isAllowedRpcMethod, validateRpcRequest } from "../lib/rpc-allowlist.ts"
import { isEthAddressInput } from "../lib/address-input.ts"
const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

test("clients can only request the three cooldown-guarded activities", () => {
  assert.deepEqual([...CLIENT_AWARDABLE_ACTIVITIES], ["daily_login", "market_refresh", "app_share"])
  for (const bad of ["first_time", "referral_bonus", "referral_signup", "game_play", "weekly_reset", "wallet_auth", "make_good", "", null, undefined, 5, {}]) {
    assert.equal(isClientAwardableActivity(bad), false, String(bad))
  }
  assert.equal(isClientAwardableActivity("app_share"), true)
})

test("auth/points rejects unknown activity types before calling the points system", async () => {
  const src = await read("app/api/auth/points/route.ts")
  const gate = src.indexOf("isClientAwardableActivity(activityType)")
  assert.ok(gate !== -1 && gate < src.indexOf("callPointsSystem(await loadPointsSystem(), \"POST\""))
})

test("points-system takes the cooldown slot atomically before crediting and releases it on failure", async () => {
  const src = await read("app/api/points-system/route.ts")
  assert.ok(src.indexOf("db.claimCooldownSlot(") < src.indexOf("db.addActivity("))
  assert.match(src, /releaseCooldownSlot\(/)
  assert.match(src, /db\.hasActivity\(fid, "first_time"\)/)
  assert.doesNotMatch(src, /details: errorMessage/)
  const db = await read("lib/database.ts")
  assert.match(db, /\.or\(`\$\{column\}\.is\.null,\$\{column\}\.lt\.\$\{cutoff\}`\)/)
})

test("swap slippage is capped at 5% everywhere and warned above 3%", async () => {
  assert.equal(MAX_SLIPPAGE_BPS, 500); assert.equal(WARN_SLIPPAGE_BPS, 300)
  assert.equal(agentSlippageBps(null), 100)
  assert.equal(agentSlippageBps(50), 500)
  assert.equal(agentSlippageBps(2.5), 250)
  assert.equal(agentSlippageBps(0), 5)
  assert.equal(agentSlippageBps(NaN), 100)
  assert.match(await read("app/api/swap/build/route.ts"), /slippage > MAX_SLIPPAGE_BPS/)
  assert.match(await read("app/api/toad-agent/route.ts"), /agentSlippageBps\(slippagePercent\)/)
  assert.match(await read("components/agent/swap-confirm-card.tsx"), /slippageBps > WARN_SLIPPAGE_BPS/)
})

test("coinbase-rpc relays only single, allow-listed read calls", () => {
  assert.equal(isAllowedRpcMethod("eth_call"), true)
  for (const m of ["eth_sendRawTransaction", "debug_traceCall", "eth_getLogs", "", null]) assert.equal(isAllowedRpcMethod(m), false, String(m))
  assert.equal(validateRpcRequest([{ method: "eth_call" }]).ok, false)
  assert.equal(validateRpcRequest({ method: "eth_sendRawTransaction", params: [] }).ok, false)
  assert.equal(validateRpcRequest({ method: "eth_call", params: "x" }).ok, false)
  const ok = validateRpcRequest({ method: "eth_blockNumber" })
  assert.equal(ok.ok, true); assert.deepEqual(ok.request.params, [])
})

test("proxy inputs must be real addresses", () => {
  assert.equal(isEthAddressInput("0x" + "a".repeat(40)), true)
  for (const bad of ["vitalik.eth", "0x123", "../../x", "0x" + "g".repeat(40), null, 5]) assert.equal(isEthAddressInput(bad), false, String(bad))
})

test("operator-only and removed routes", async () => {
  assert.match(await read("app/api/leaderboard/route.ts"), /export async function DELETE[\s\S]{0,200}isInternalRequest\(request\)/)
  await assert.rejects(read("app/api/user/route.ts"))
  assert.doesNotMatch(await read("app/api/auth/me/route.ts"), /NEYNAR_API_DOCS/)
  assert.match(await read("app/api/toad-agent/route.ts"), /export const maxDuration = 60/)
})
