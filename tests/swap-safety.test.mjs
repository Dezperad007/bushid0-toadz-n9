/** Phase A swap safety: impact gate, re-quote check, pinned router, rate limits, scan parsing, palette. */
import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import {
  IMPACT_CONFIRM_PCT, IMPACT_WARN_PCT, KYBER_ROUTER_BASE, MAX_SLIPPAGE_BPS, REQUOTE_TOLERANCE_BPS,
  compareBuildToShown, impactFromLegs, impactLevel, isPinnedRouter, typedConfirmOk, validateSwapTxs,
} from "../lib/swap-limits.ts"
import { parseGoPlus } from "../lib/token-security.ts"
const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

const ROUTER = KYBER_ROUTER_BASE
const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE"
const TOBY = "0xb8D98a102b0079B69FFbc760C8d857A31653e56e"
const EVIL = "0x000000000000000000000000000000000000dEaD"
const approve = (spender, amount) =>
  "0x095ea7b3" + spender.slice(2).toLowerCase().padStart(64, "0") + BigInt(amount).toString(16).padStart(64, "0")

test("thresholds: warn at 3%, typed confirmation at 15%, slippage cap still 5%", () => {
  assert.equal(IMPACT_WARN_PCT, 3)
  assert.equal(IMPACT_CONFIRM_PCT, 15)
  assert.equal(MAX_SLIPPAGE_BPS, 500)
  assert.equal(impactLevel(-0.3), "ok")
  assert.equal(impactLevel(-3), "warn")
  assert.equal(impactLevel(-14.99), "warn")
  assert.equal(impactLevel(-15), "severe")
  assert.equal(impactLevel(-38.4), "severe")
  assert.equal(impactLevel(2), "ok")
  assert.equal(impactLevel(null), "unknown")
  assert.equal(impactLevel(Number.NaN), "unknown")
  assert.ok(typedConfirmOk("SWAP") && typedConfirmOk(" swap ") && !typedConfirmOk("SWA") && !typedConfirmOk(""))
})

test("spot impact: the BUSHID0TOADZ7 case (router had no output USD) is now measured", () => {
  // 0.05 ETH ≈ $84.85 in; 34,965,388 tokens out at the $0.000001514 spot.
  const imp = impactFromLegs(84.85, 34_965_388 * 0.000001514)
  assert.ok(imp !== null && imp < -35 && imp > -40, String(imp))
  assert.equal(impactLevel(imp), "severe")
  assert.equal(impactFromLegs(84.85, 0), null)
  assert.equal(impactFromLegs(null, 10), null)
})

test("re-quote check: more than ~1% worse than shown is re-shown, never signed", () => {
  assert.equal(REQUOTE_TOLERANCE_BPS, 100)
  assert.deepEqual(compareBuildToShown("1000000", "1000000"), { ok: true, worseBps: 0 })
  assert.deepEqual(compareBuildToShown("1000000", "1200000"), { ok: true, worseBps: 0 })
  assert.equal(compareBuildToShown("1000000", "995000").ok, true) // 0.5%
  assert.equal(compareBuildToShown("1000000", "990000").ok, true) // exactly 1%
  const worse = compareBuildToShown("1000000", "985000") // 1.5%
  assert.equal(worse.ok, false)
  assert.equal(worse.worseBps, 150)
  assert.equal(compareBuildToShown(null, "1").ok, false)
  assert.equal(compareBuildToShown("abc", "1").ok, false)
  assert.equal(compareBuildToShown("0", "1").ok, false)
})

test("pinned router: only the KyberSwap router may be the target or the approval spender", () => {
  assert.ok(isPinnedRouter(ROUTER) && isPinnedRouter(ROUTER.toLowerCase()) && !isPinnedRouter(EVIL) && !isPinnedRouter(undefined))
  // ETH sell: one tx to the router, value ≤ amount
  assert.equal(validateSwapTxs([{ to: ROUTER, data: "0xe21fd0e9", value: "1000" }], { sellToken: NATIVE, amountInRaw: "1000" }), null)
  assert.match(validateSwapTxs([{ to: EVIL, data: "0x", value: "1000" }], { sellToken: NATIVE, amountInRaw: "1000" }), /not the KyberSwap router/)
  assert.match(validateSwapTxs([{ to: ROUTER, data: "0x", value: "2000" }], { sellToken: NATIVE, amountInRaw: "1000" }), /more ETH/)
  // Token sell: exact approval to the router, then swap with no ETH
  const ok = [{ to: TOBY, data: approve(ROUTER, 500), value: "0" }, { to: ROUTER, data: "0xe21fd0e9", value: "0" }]
  assert.equal(validateSwapTxs(ok, { sellToken: TOBY, amountInRaw: "500" }), null)
  assert.match(validateSwapTxs([{ to: TOBY, data: approve(EVIL, 500) }, ok[1]], { sellToken: TOBY, amountInRaw: "500" }), /spender is not/)
  assert.match(validateSwapTxs([{ to: TOBY, data: approve(ROUTER, 10n ** 70n) }, ok[1]], { sellToken: TOBY, amountInRaw: "500" }), /larger than the swap/)
  assert.match(validateSwapTxs([{ to: EVIL, data: approve(ROUTER, 500) }, ok[1]], { sellToken: TOBY, amountInRaw: "500" }), /not for the token/)
  assert.match(validateSwapTxs([ok[0], { to: ROUTER, data: "0x", value: "5" }], { sellToken: TOBY, amountInRaw: "500" }), /send ETH/)
  assert.match(validateSwapTxs([ok[0], ok[0], ok[1]], { sellToken: TOBY, amountInRaw: "500" }), /Unexpected/)
  assert.match(validateSwapTxs([], { sellToken: TOBY, amountInRaw: "500" }), /nothing to sign/)
})

test("router pin is enforced server-side (Kyber responses, approval spender, build route) and client-side", async () => {
  const kyber = await read("lib/kyberswap.ts")
  assert.equal((kyber.match(/isPinnedRouter\(/g) ?? []).length, 2)
  assert.match(kyber, /to: KYBER_ROUTER_BASE/)
  const svc = await read("lib/swap-service.ts")
  assert.match(svc, /getAllowance\(tokenIn, wallet, KYBER_ROUTER_BASE\)/)
  assert.match(svc, /const spender = KYBER_ROUTER_BASE/)
  assert.doesNotMatch(svc, /built\.routerAddress/)
  const build = await read("app/api/swap/build/route.ts")
  assert.match(build, /validateSwapTxs\(built\.txs/)
  assert.match(build, /minAmountOutFormatted: fmt\(/)
  assert.match(build, /slippage > MAX_SLIPPAGE_BPS/)
  const tx = await read("lib/wallet-tx.ts")
  assert.match(tx, /validateSwapTxs\(build\.txs/)
  assert.match(tx, /compareBuildToShown\(params\.shownOutRaw, build\.amountOut\)/)
})

test("all three surfaces build through the checked path and gate high impact behind typed SWAP", async () => {
  for (const f of ["components/agent/swap-confirm-card.tsx", "components/toad-agent-trade.tsx", "components/toad-agent-army-swap.tsx"]) {
    const src = await read(f)
    assert.match(src, /buildCheckedSwap\(/, f)
    assert.doesNotMatch(src, /fetch\("\/api\/swap\/build"/, f)
    assert.match(src, /HighImpactConfirm/, f)
    assert.match(src, /typedConfirmOk\(typed\)/, f)
  }
  const card = await read("components/agent/swap-confirm-card.tsx")
  assert.match(card, /RequoteNotice/)
  assert.match(card, /slippageBps > WARN_SLIPPAGE_BPS/)
  const trade = await read("components/toad-agent-trade.tsx")
  assert.match(trade, /RequoteNotice/)
  assert.match(trade, /Min\. received \(router\)/)
  assert.match(trade, /setRouterMin\(checked\.build\.minAmountOutFormatted\)/)
  const army = await read("components/toad-agent-army-swap.tsx")
  assert.match(army, /markRequoted\(/)
})

test("approvals wait for a receipt or allowance, not a fixed 2.5s", async () => {
  const tx = await read("lib/wallet-tx.ts")
  assert.doesNotMatch(tx, /setTimeout\(r, 2500\)/)
  assert.match(tx, /if \(isApproval\) await waitForApproval\(/)
  assert.match(tx, /0xdd62ed3e/) // allowance(owner, spender)
})

test("quotes fall back to spot prices for impact and add the GoPlus scan", async () => {
  const svc = await read("lib/swap-service.ts")
  assert.match(svc, /priceImpactSource/)
  assert.match(svc, /legUsd\(quote\.amountOutUsd, buyTok/)
  assert.match(svc, /getTokenSecurity\(buyTok\.address\)/)
})

test("GoPlus parsing: honeypot, taxes and owner powers become warnings the trust tiers understand", () => {
  assert.equal(parseGoPlus(null), null)
  const clean = parseGoPlus({ is_honeypot: "0", buy_tax: "0", sell_tax: "0", cannot_sell_all: "0" })
  assert.deepEqual(clean.warnings, [])
  assert.equal(clean.honeypot, false)
  const unknownTax = parseGoPlus({ is_honeypot: "0", buy_tax: "", sell_tax: "" })
  assert.equal(unknownTax.sellTaxPct, null)
  const bad = parseGoPlus({ is_honeypot: "1", sell_tax: "0.25", buy_tax: "0.02", cannot_sell_all: "1", owner_change_balance: "1" })
  assert.equal(bad.honeypot, true)
  assert.equal(bad.sellTaxPct, 25)
  assert.ok(bad.warnings.some((w) => /honeypot/i.test(w)))
  assert.ok(bad.warnings.some((w) => /high sell tax \(25\.0%\)/.test(w)))
  assert.ok(bad.warnings.some((w) => /2\.0% buy tax/.test(w)))
  assert.ok(bad.warnings.some((w) => /cannot sell/.test(w)))
  assert.ok(bad.warnings.some((w) => /scam/.test(w)))
})

test("public quote/build/wallet/token/RPC routes are rate limited per IP (shared limiter)", async () => {
  const lim = await read("lib/route-rate-limit.ts")
  assert.match(lim, /sharedRateLimit\(key, limit, windowMs\)\) \?\? rateLimit\(key, limit, windowMs\)/)
  assert.match(lim, /status: 429/)
  const routes = {
    "app/api/swap/route-quote/route.ts": ["swap-quote", 2],
    "app/api/swap/build/route.ts": ["swap-build", 1],
    "app/api/wallet/tokens/route.ts": ["wallet-tokens", 1],
    "app/api/wallet/logo/route.ts": ["wallet-logo", 1],
    "app/api/tokens/search/route.ts": ["tokens-search", 1],
    "app/api/tokens/verify/route.ts": ["tokens-verify", 1],
    "app/api/coinbase-rpc/route.ts": ["coinbase-rpc", 2],
  }
  for (const [f, [name, n]] of Object.entries(routes)) {
    const src = await read(f)
    const hits = src.match(new RegExp(`limitRoute\\((req|request), ["']${name}["']\\)`, "g")) ?? []
    assert.equal(hits.length, n, f)
  }
})

test("CMC 400 is 'not checked', never a false ✗", async () => {
  const v = await read("lib/token-verification.ts")
  assert.doesNotMatch(v, /status === 400/)
  assert.doesNotMatch(v, /v: false \}\)\n\s+return false/)
})

test("agent: token list comes from base-tokens, BUSHID0TOADZ7 out of price tools but known, no $1 stablecoin fallback", async () => {
  const src = await read("app/api/toad-agent/route.ts")
  assert.match(src, /Object\.values\(BASE_TOKENS\)/)
  assert.match(src, /AGENT_PRICE_EXCLUDED = new Set\(\['BUSHID0TOADZ7'\]\)/)
  assert.doesNotMatch(src, /stablecoin-peg/)
  // The BUSHID0TOADZ7 facts now live in the lore canon that builds the prompt.
  assert.match(src, /buildAgentPrompt\(canonPromptBlock\(\)/)
  const canon = await read("lib/lore-canon.ts")
  assert.match(canon, /0x28736234cb2d7b305ce07157f6bc07daca08f3b7/)
  assert.match(canon, /formerly named bushid0toadz1111/)
  assert.match(canon, /not an official TOBYWORLD token/i)
  assert.match(canon, /as of late Nov 2026/)
  const sup = await read("app/api/agent/supported-tokens/route.ts")
  assert.doesNotMatch(sup, /executeTrade/)
  assert.match(sup, /executeSwap/)
  assert.match(sup, /BASE_TOKENS/)
})

test("Privy is Base-only in production builds", async () => {
  const cfg = await read("lib/privy/config.ts")
  assert.match(cfg, /PRIVY_BASE_ONLY = process\.env\.NODE_ENV === "production"/)
  assert.match(cfg, /PRIVY_BASE_ONLY \? \(\[base\] as const\)/)
  const stack = await read("components/privy/privy-provider-stack.tsx")
  assert.match(stack, /supportedChains: \[\.\.\.PRIVY_SUPPORTED_CHAINS\]/)
  assert.match(stack, /PRIVY_BASE_ONLY\s*\n?\s*\? createConfig\(\{ chains: \[base\]/)
})

test("agent swap surfaces are gold, not emerald, and the #123d70 chips are gone", async () => {
  for (const f of [
    "components/agent/swap-confirm-card.tsx", "components/agent/agent-cards.tsx", "components/agent/tool-result.tsx",
    "components/agent/swap-safety.tsx", "components/toad-agent-army-swap.tsx", "components/toad-agent-trade.tsx",
  ]) {
    const src = await read(f)
    assert.doesNotMatch(src, /emerald/, f)
    assert.doesNotMatch(src, /#123d70/i, f)
  }
})
