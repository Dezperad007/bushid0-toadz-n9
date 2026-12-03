import test from "node:test"
import assert from "node:assert/strict"
import { readFile, access } from "node:fs/promises"
import { validateDistributionRequest, TOKEN_DISTRIBUTION_MAX_TOKENS } from "../lib/token-distribution-limits.ts"
import { DEFAULT_MAX_TOKENS_PER_CLAIM } from "../lib/claim-price-safety.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")
const SYMS = ["TOBY", "TABOSHI", "PATIENCE", "BUSHID0TOADZ7"]
const R = "0x1234567890abcdef1234567890abcdef12345678"

// Largest live payouts in token_claims on 2026-12-03 (read-only query).
const LARGEST_LIVE = { TOBY: 41_666_666.67, TABOSHI: 0.00821713, PATIENCE: 0.0458206, BUSHID0TOADZ7: 123_075 }

test("M-3: the ceiling sits above every real payout so legitimate amounts still pass", () => {
  for (const [sym, amt] of Object.entries(LARGEST_LIVE)) {
    assert.ok(TOKEN_DISTRIBUTION_MAX_TOKENS[sym] > amt, sym)
    const r = validateDistributionRequest({ recipientAddress: R, tokenAmount: amt, tokenSymbol: sym }, SYMS)
    assert.equal(r.ok, true, sym)
  }
})

test("M-3: over-ceiling, negative, NaN, string, exponent and missing amounts are rejected", () => {
  for (const tokenAmount of [TOKEN_DISTRIBUTION_MAX_TOKENS.TOBY + 1, -1, 0, Number.NaN, Infinity, "5", 1e21, 1e-7, undefined]) {
    const r = validateDistributionRequest({ recipientAddress: R, tokenAmount, tokenSymbol: "TOBY" }, SYMS)
    assert.equal(r.ok, false, String(tokenAmount))
  }
})

test("M-3: token symbol is required (no random pick) and recipients must be real addresses", () => {
  assert.equal(validateDistributionRequest({ recipientAddress: R, tokenAmount: 1 }, SYMS).ok, false)
  assert.equal(validateDistributionRequest({ recipientAddress: R, tokenAmount: 1, tokenSymbol: "ETH" }, SYMS).ok, false)
  for (const recipientAddress of ["", "0x123", "0x" + "0".repeat(40), null, "vitalik.eth"]) {
    assert.equal(validateDistributionRequest({ recipientAddress, tokenAmount: 1, tokenSymbol: "TOBY" }, SYMS).ok, false, String(recipientAddress))
  }
  assert.equal(validateDistributionRequest(null, SYMS).ok, false)
})

test("M-3: token-distribution validates before signing; batch-distribution is gone", async () => {
  const src = await read("app/api/token-distribution/route.ts")
  assert.ok(src.indexOf("validateDistributionRequest(") !== -1)
  assert.ok(src.indexOf("validateDistributionRequest(") < src.indexOf("wallet.signTransaction("))
  assert.doesNotMatch(src, /Math\.random\(\)/)
  await assert.rejects(access(new URL("../app/api/batch-distribution/route.ts", import.meta.url)))
  const vercel = await read("vercel.json")
  assert.doesNotMatch(vercel, /batch-distribution/)
})

test("M-3: ceilings match the claim per-claim token caps", () => {
  assert.deepEqual({ ...TOKEN_DISTRIBUTION_MAX_TOKENS }, { ...DEFAULT_MAX_TOKENS_PER_CLAIM })
})
