import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import {
  DEFAULT_CLAIM_PRICE_CONFIG as cfg, checkClaimCaps, checkPriceDeviation, claimPriceConfig,
  pickMostLiquidBasePair, referencePriceFromClaims, resolveSafeClaimPrice,
} from "../lib/claim-price-safety.ts"

const TOKEN = "0x" + "a".repeat(40)
const pair = (over = {}) => ({ chainId: "base", priceUsd: "0.01", baseToken: { address: TOKEN }, liquidity: { usd: 50_000 }, pairAddress: "0xp1", ...over })

test("price comes from the most liquid Base pair where the token is the BASE token", () => {
  const best = pickMostLiquidBasePair([
    pair({ priceUsd: "9", liquidity: { usd: 12_000 } }),
    pair({ priceUsd: "0.02", liquidity: { usd: 80_000 } }),
    pair({ priceUsd: "100", liquidity: { usd: 9_000_000 }, chainId: "ethereum" }),
    pair({ priceUsd: "100", liquidity: { usd: 9_000_000 }, baseToken: { address: "0x" + "b".repeat(40) } }),
  ], TOKEN.toUpperCase().replace("0X", "0x"), 10_000)
  assert.equal(best?.price, 0.02)
})

test("thin, missing or junk pairs pause the token (no stale fallback)", () => {
  assert.equal(pickMostLiquidBasePair([pair({ liquidity: { usd: 500 } })], TOKEN, 10_000), null)
  assert.equal(pickMostLiquidBasePair([], TOKEN, 10_000), null)
  assert.equal(pickMostLiquidBasePair(null, TOKEN, 10_000), null)
  assert.equal(pickMostLiquidBasePair([pair({ priceUsd: "0" }), pair({ priceUsd: "abc" })], TOKEN, 0), null)
})

test("deviation: a price far below recent claims is refused, a normal move is fine", () => {
  assert.equal(checkPriceDeviation(1, null, cfg).ok, true)
  assert.equal(checkPriceDeviation(0.9, 1, cfg).ok, true)
  assert.equal(checkPriceDeviation(0.4, 1, cfg).ok, false)
  assert.equal(checkPriceDeviation(3.5, 1, cfg).ok, false)
  assert.equal(checkPriceDeviation(0, 1, cfg).ok, false)
  assert.equal(checkPriceDeviation(NaN, null, cfg).ok, false)
})

test("reference price is the median implied by recent live claims", () => {
  const usd = (p) => (p / 500) * 0.03
  const claims = [{ points_used: 500, amount: 3 }, { points_used: 500, amount: 6 }, { points_used: 500, amount: 4 }, { points_used: null, amount: 1 }, { points_used: 100, amount: 0 }]
  assert.equal(referencePriceFromClaims(claims, usd), 0.03 / 4)
  assert.equal(referencePriceFromClaims([], usd), null)
})

test("caps: USD and token limits are enforced and unknown symbols are refused", () => {
  assert.equal(checkClaimCaps("TOBY", 0.03, 1_000_000, cfg).ok, true)
  assert.equal(checkClaimCaps("TOBY", 2, 1, cfg).ok, false)
  assert.equal(checkClaimCaps("TABOSHI", 0.03, 5, cfg).ok, false)
  assert.equal(checkClaimCaps("NOPE", 0.03, 1, cfg).ok, false)
  assert.equal(checkClaimCaps("TOBY", 0.03, Infinity, cfg).ok, false)
  // The biggest live claims in the last 60 days stay far below the caps.
  assert.equal(checkClaimCaps("BUSHID0TOADZ7", 0.22, 84_670.72, cfg).ok, true)
  assert.equal(checkClaimCaps("TOBY", 0.04, 12_598_425.19, cfg).ok, true)
})

test("env overrides are positive numbers only; deviation limits are clamped", () => {
  const c = claimPriceConfig({ CLAIM_MIN_LIQUIDITY_USD: "25000", CLAIM_MAX_USD: "-3", CLAIM_PRICE_MAX_DROP: "5", CLAIM_MAX_TOKENS_TOBY: "oops" })
  assert.equal(c.minLiquidityUsd, 25_000)
  assert.equal(c.maxUsdPerClaim, cfg.maxUsdPerClaim)
  assert.equal(c.maxDrop, 0.95)
  assert.equal(c.maxTokensPerClaim.TOBY, cfg.maxTokensPerClaim.TOBY)
})

const deps = (pairs, claims = []) => ({
  fetchPairs: async () => { if (pairs instanceof Error) throw pairs; return pairs },
  loadRecentClaims: async () => { if (claims instanceof Error) throw claims; return claims },
  usdForPoints: (p) => (p / 500) * 0.03,
})

test("resolveSafeClaimPrice: fixed-price token, market token, paused cases", async () => {
  assert.deepEqual(await resolveSafeClaimPrice("BUSHID0TOADZ7", TOKEN, cfg, deps(new Error("down"))), { ok: true, price: 0.000015, source: "fixed" })
  const ok = await resolveSafeClaimPrice("TOBY", TOKEN, cfg, deps([pair({ priceUsd: "0.01" })], [{ points_used: 500, amount: 3 }]))
  assert.equal(ok.ok, true); assert.equal(ok.price, 0.01)
  assert.equal((await resolveSafeClaimPrice("TOBY", TOKEN, cfg, deps(new Error("down")))).ok, false)
  assert.equal((await resolveSafeClaimPrice("TOBY", TOKEN, cfg, deps([pair({ liquidity: { usd: 10 } })]))).ok, false)
  // price crashed 10x vs recent claims (0.03/3 = 0.01) => paused
  assert.equal((await resolveSafeClaimPrice("TOBY", TOKEN, cfg, deps([pair({ priceUsd: "0.001" })], [{ points_used: 500, amount: 3 }]))).ok, false)
  // reference lookup failing does not unlock anything, liquidity + caps still apply
  assert.equal((await resolveSafeClaimPrice("TOBY", TOKEN, cfg, deps([pair()], new Error("db")))).ok, true)
})

test("claim route pays only from the safe price and re-checks the caps before reserving anything", async () => {
  const src = await readFile(new URL("../app/api/auth/claim/route.ts", import.meta.url), "utf8")
  assert.match(src, /s\.symbol === selectedToken\.symbol && s\.inStock\)\?\.priceUsd \?\? 0/)
  assert.doesNotMatch(src, /getCurrentTokenPrice\(selectedToken\.symbol\)/)
  const caps = src.indexOf("checkClaimCaps(selectedToken.symbol")
  assert.ok(caps !== -1 && caps < src.indexOf('from("claim_fee_reservations").insert'), "caps must run before the fee tx is reserved")
  assert.ok(caps < src.indexOf('rpc("claim_points"'), "caps must run before points are deducted")
})
