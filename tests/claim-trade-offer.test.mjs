/** Optional BUSHID0TOADZ7 claim trade offer: eligibility, keep advice, and UI wiring. */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  CLAIM_TRADE_SLIPPAGE_BPS,
  CLAIM_TRADE_SOURCE,
  CLAIM_TRADE_TARGETS,
  assessClaimTradeQuote,
  claimSellAmount,
  isBushid7Claim,
  isClaimTradeTarget,
  shouldOfferClaimTrade,
} from "../lib/claim-trade-offer.ts"

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

test("only a live BUSHID0TOADZ7 claim offers the optional trade", () => {
  assert.equal(CLAIM_TRADE_SOURCE, "BUSHID0TOADZ7")
  assert.deepEqual([...CLAIM_TRADE_TARGETS], ["TOBY", "TABOSHI", "PATIENCE"])
  assert.equal(isBushid7Claim("BUSHID0TOADZ7"), true)
  assert.equal(isBushid7Claim("$bushidotoadz7"), true)
  assert.equal(isBushid7Claim("TOBY"), false)
  assert.equal(isClaimTradeTarget("TOBY"), true)
  assert.equal(isClaimTradeTarget("BUSHID0TOADZ7"), false)
  assert.equal(shouldOfferClaimTrade({ symbol: "BUSHID0TOADZ7", tokens: 11333.333, live: true }), true)
  assert.equal(shouldOfferClaimTrade({ symbol: "TOBY", tokens: 10, live: true }), false)
  assert.equal(shouldOfferClaimTrade({ symbol: "BUSHID0TOADZ7", tokens: 11333.333, live: false }), false)
  assert.equal(shouldOfferClaimTrade({ symbol: "BUSHID0TOADZ7", tokens: 0, live: true }), false)
})

test("claim sell amount stays a plain decimal string", () => {
  assert.equal(claimSellAmount(11333.333), "11333.333")
  assert.equal(claimSellAmount(0), "0")
  assert.equal(claimSellAmount(Number.NaN), "0")
})

test("thin BUSHID0TOADZ7 quotes suggest keeping the token", () => {
  // Live Kyber sample for a 500-pt claim: ~$0.014 out, ~$0.016 gas, claim marked $0.17.
  const advice = assessClaimTradeQuote({
    sellUsd: 0.014,
    buyUsd: 0.014,
    gasUsd: 0.016,
    priceImpactPct: -8,
    claimUsd: 0.17,
  })
  assert.equal(advice.keepSuggested, true)
  assert.match(advice.summary, /Claim mark is \$0\.170/)
  assert.match(advice.summary, /Live market/)
  assert.match(advice.summary, /\$0\.014/)
  assert.match(advice.summary, /Keeping BUSHID0TOADZ7/)
  assert.doesNotMatch(advice.summary, /liquidity/i)
})

test("a fair quote with small impact does not push Keep", () => {
  const advice = assessClaimTradeQuote({
    sellUsd: 1.2,
    buyUsd: 1.18,
    gasUsd: 0.01,
    priceImpactPct: -0.4,
    claimUsd: 1.2,
  })
  assert.equal(advice.keepSuggested, false)
  assert.equal(advice.summary, "")
})

test("claim modal wires the optional offer and never auto-trades", () => {
  const page = read("app/page.tsx")
  const card = read("components/claim-trade-suggestion.tsx")
  const prompt = read("lib/agent-prompt.ts")
  const confirm = read("components/agent/swap-confirm-card.tsx")
  const agent = read("components/toad-agent-chat.tsx")
  assert.match(page, /<ClaimTradeSuggestion/)
  assert.match(page, /previewClaim/)
  assert.match(page, /mode === "bushid7"/)
  assert.match(page, /process\.env\.NODE_ENV !== "development"/)
  assert.match(page, /z-\[10050\]/)
  assert.match(card, /Keep it/)
  assert.match(card, /\/api\/swap\/route-quote/)
  assert.match(card, /presentation="claim"/)
  assert.match(card, /Claim mark/)
  assert.match(card, /Live market/)
  assert.match(page, /claim mark/)
  assert.match(page, /max-h-\[calc\(100dvh-5\.5rem\)\]/)
  assert.match(card, /never trades this drip on its own/)
  assert.doesNotMatch(card, /executeSwap|sendSequential|buildCheckedSwap/)
  assert.match(confirm, /presentation\?: "default" \| "claim"/)
  assert.match(confirm, /!claimFlow && <TobyworldAdvisory/)
  assert.match(confirm, /buildCheckedSwap\(/)
  assert.match(agent, /shareModalOpen/)
  assert.equal(CLAIM_TRADE_SLIPPAGE_BPS, 300)
  assert.match(prompt, /never trade it automatically/)
})
