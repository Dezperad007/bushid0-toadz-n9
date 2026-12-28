// Lore canon + agent prompt (phase C). Pure modules only; no network, no database.
import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import {
  CANON, SAVED_RULES, canonPromptBlock, EMOJI_RULES, citationFor, citeSource, searchCanon, rankPosts,
  queryTerms, tokenLoreRole, riddleHint, explainSwapCard, decodeEntities,
} from "../lib/lore-canon.ts"
import { buildAgentPrompt } from "../lib/agent-prompt.ts"
import { buildAppGuide } from "../lib/app-guide.ts"
import { GAME_PLAY_RULE_LINES } from "../lib/game-play-policy.ts"
import { LORE_RIDDLES, LORE_QUOTES } from "../lib/toby-lore.ts"

const posts = JSON.parse(await readFile(new URL("./fixtures/lore-canon-posts.json", import.meta.url), "utf8"))
const prompt = buildAgentPrompt(canonPromptBlock(), EMOJI_RULES, buildAppGuide(GAME_PLAY_RULE_LINES))

test("every canon fact has at least one source, and ids are unique", () => {
  const ids = new Set()
  for (const f of CANON) {
    assert.ok(f.sources.length > 0, `${f.id} has no source`)
    assert.ok(!ids.has(f.id), `duplicate id ${f.id}`)
    ids.add(f.id)
    for (const s of f.sources) {
      assert.ok(["post", "quote", "rule"].includes(s.kind), `${f.id}: bad source kind`)
      if (s.kind === "post") {
        assert.match(s.postId, /^\d{18,20}$/, `${f.id}: post id`)
        assert.match(s.date, /^\d{4}-\d{2}-\d{2}$/, `${f.id}: date`)
        const row = posts[s.rowId]
        assert.ok(row, `${f.id}: lore_posts row ${s.rowId} missing from fixture`)
        assert.equal(row.handle, s.handle, `${f.id}: handle`)
        assert.equal(row.postId, s.postId, `${f.id}: post id mismatch`)
        assert.equal(row.date, s.date, `${f.id}: date mismatch`)
      }
      if (s.kind === "rule") assert.ok(Object.values(SAVED_RULES).includes(s.rule), `${f.id}: unknown saved rule`)
      if (s.kind === "quote") assert.ok(LORE_QUOTES.some((q) => q.source?.text === s.text), `${f.id}: quote not in LORE_QUOTES`)
    }
  }
})

test("verbatim excerpts appear character-for-character in a cited post", () => {
  for (const f of CANON) {
    const texts = f.sources.filter((s) => s.kind === "post").map((s) => posts[s.rowId].text)
    for (const v of f.verbatim ?? []) {
      assert.ok(texts.some((t) => t.includes(v)), `${f.id}: "${v}" is not in its cited posts`)
    }
  }
})

test("saved rules are in the canon: emoji, sacred numbers, credit, ownership", () => {
  const all = CANON.flatMap((f) => f.sources.filter((s) => s.kind === "rule").map((s) => s.rule))
  for (const r of [SAVED_RULES.taboshiEmoji, SAVED_RULES.patienceEmoji, SAVED_RULES.sacredNumbers, SAVED_RULES.communityApp, SAVED_RULES.notOwner, SAVED_RULES.tournamentCycles]) {
    assert.ok(all.includes(r), `rule not used: ${r}`)
  }
  assert.match(SAVED_RULES.taboshiEmoji, /🍃/)
  assert.match(SAVED_RULES.patienceEmoji, /🔺/)
  assert.match(SAVED_RULES.sacredNumbers, /777,777,777/)
  assert.match(SAVED_RULES.sacredNumbers, /1,111/)
})

test("prompt: no redistribution line, no banned words or die emoji", () => {
  assert.doesNotMatch(prompt, /redistribut/i)
  assert.doesNotMatch(prompt, /\b(tracker|dice|rolls?|rolled|rolling)\b/i)
  assert.ok(!prompt.includes("🎲"))
  assert.doesNotMatch(prompt, /1% /)
})

test("prompt: TABOSHI is a token, not an NFT; emoji rules; seven virtues listed", () => {
  assert.doesNotMatch(prompt, /TABOSHI[^\n]{0,40}\bNFT\b/i)
  assert.match(prompt, /TABOSHI 🍃/)
  assert.match(prompt, /PATIENCE 🔺/)
  assert.match(prompt, /777,777,777 and 1,111/)
  const virtues = prompt.match(/THE SEVEN BUSHIDO VIRTUES[^\n]*\n([^\n]+)\n([^\n]+)/)
  assert.ok(virtues, "virtue table present")
  assert.equal((virtues[1] + " | " + virtues[2]).split("|").length, 7)
  assert.match(prompt, /義 勇 仁 礼 誠 名誉 忠義/)
  assert.doesNotMatch(prompt, /480\+ suns/)
})

test("prompt: app guide covers points labels, Super Toby caps, unified sign-in, and Tournament Cycles", () => {
  assert.match(prompt, /All unclaimed points/)
  assert.match(prompt, /Today's game points/)
  assert.match(prompt, /15 base points/)
  assert.match(prompt, /150 game points/)
  assert.match(prompt, /Cycle 1/)
  assert.match(prompt, /Toad Hoard/)
  assert.match(prompt, /50% \/ 30% \/ 20%/)
  assert.doesNotMatch(prompt, /cycle pot/)
  assert.match(prompt, /unified wallet sign-in/i)
  assert.doesNotMatch(prompt, /BRETT/)
})

test("prompt: community credit, no ownership, archived toadgod, no ToadKart lore", () => {
  assert.match(prompt, /community made app, credited to @Bushid0toadz7/)
  assert.match(prompt, /never imply that the user, this app or you own/i)
  assert.match(prompt, /archived post/)
  assert.doesNotMatch(prompt, /x\.com\/toadgod1017/)
  assert.doesNotMatch(prompt, /toadkart[^\n]*(lore|story)[^\n]*(is|are) (part|canon)/i)
  assert.match(prompt, /ToadKart is a separate fan game/)
})

test("prompt: unsourced 'sacred words' are no longer presented as quotes", () => {
  for (const s of ["We move not by leaps. We move by stillness.", "Patience can only be earned", "Choose seed of doubt, harvest dust", "Keep leaves. Keep patience. Keep TOBY"]) {
    assert.ok(!prompt.includes(s), `unsourced quote still in prompt: ${s}`)
  }
})

test("citations: toadgod is an archived post without a link; others link to x.com", () => {
  const a = citationFor("toadgod1017", "1945863123933499620", "2025-07-17T10:00:00Z")
  assert.equal(a.url, null)
  assert.equal(a.archived, true)
  assert.equal(a.label, "@toadgod1017 · archived post · 2025-07-17 · post 1945863123933499620")
  const b = citationFor("@sat0ai", "1866711473109827936", "2024-12-11")
  assert.equal(b.url, "https://x.com/sat0ai/status/1866711473109827936")
  assert.equal(b.archived, false)
  for (const f of CANON) for (const s of f.sources) {
    const c = citeSource(s)
    if ("url" in c && c.handle === "@toadgod1017") assert.equal(c.url, null)
  }
})

test("search: canon finds the right facts; posts are ranked from the stored corpus only", () => {
  assert.equal(searchCanon("what is patience")[0].id, "patience-token")
  assert.equal(searchCanon("what is taboshi")[0].id, "taboshi-token")
  assert.equal(searchCanon("what is bushidotoadz7")[0].id, "bushidotoadz7-coin")
  assert.equal(searchCanon("sacred numbers")[0].id, "sacred-numbers")
  assert.equal(searchCanon("Cycle 1")[0].id, "tournament-cycles")
  assert.equal(searchCanon("tournament cycles Toad Hoard")[0].id, "tournament-cycles")
  assert.equal(searchCanon("what is the cycle")[0].id, "the-cycle")
  assert.deepEqual(searchCanon("pizza recipe"), [])
  assert.ok(queryTerms("🍃").includes("taboshi"))
  const corpus = Object.entries(posts).map(([id, p]) => ({ id: Number(id), handle: p.handle, post_id: p.postId, text: p.text, posted_at: p.date }))
  const hits = rankPosts(corpus, "patience grains")
  assert.ok(hits.length > 0)
  assert.ok(hits.every((h) => corpus.includes(h)))
  assert.equal(hits[0].post_id, "1946890971813474431")
  assert.ok(rankPosts(corpus, "patience", 6, "sat0ai").every((h) => h.handle === "sat0ai"))
  assert.equal(decodeEntities("core &amp; keeper"), "core & keeper")
})

test("token roles go by contract, so a cloned ticker gets no lore role", () => {
  assert.equal(tokenLoreRole("TOBY", "0xb8D98a102b0079B69FFbc760C8d857A31653e56e").id, "toby-token")
  assert.equal(tokenLoreRole("PATIENCE", "0x6d96f18f00b815b2109a3766e79f6a7ad7785624").id, "patience-token")
  assert.equal(tokenLoreRole("TOBY", "0x0000000000000000000000000000000000000001"), null)
  assert.equal(tokenLoreRole("BUSHID0TOADZ7", null).id, "bushidotoadz7-coin")
  assert.equal(tokenLoreRole("USDC", null), null)
})

test("riddle hints are stepwise and never contain the answer unless asked", () => {
  for (const r of LORE_RIDDLES) {
    const core = r.answer.split(/[(,:]/)[0].trim().toLowerCase()
    const mainWord = core.split(/\s+/).filter((w) => !/^(the|a|an)$/.test(w))[0]
    for (let lvl = 1; lvl <= 4; lvl++) {
      const h = riddleHint(r, lvl)
      assert.equal(h.hints.length, lvl)
      assert.ok(!("answer" in h), `${r.id}: answer leaked at level ${lvl}`)
      const text = h.hints.join(" ").toLowerCase()
      if (mainWord.length > 2) assert.ok(!new RegExp(`\\b${mainWord.replace(/[^\p{L}\p{N}]/gu, "")}\\b`, "u").test(text.replace(/"[^"]*"/, "")), `${r.id}: hint names the answer`)
    }
    assert.equal(riddleHint(r, 2, true).answer, r.answer)
    assert.equal(riddleHint(r, 99).level, 4)
    const lvl2 = riddleHint(r, 2).hints[1]
    assert.ok(!lvl2.includes(r.emoji), `${r.id}: level 2 leaked the emoji`)
    assert.doesNotMatch(lvl2, /symbol is /)
  }
})

test("safe-swap explainer reads the card in plain words", () => {
  const lines = explainSwapCard({
    sell: { symbol: "ETH", amount: "0.05", usd: 84.85 },
    buy: { symbol: "BUSHID0TOADZ7", amount: "34965388.5", usd: 53.08 },
    priceImpactPct: -37.43, priceImpactSource: "spot", impactLevel: "severe", slippageBps: 100, gasUsd: 0.0021,
    warnings: ["BUSHID0TOADZ7 has only $753 liquidity."], buyTrust: { level: "unverified", tier: "caution" },
    buySecurity: { honeypot: false, sellTaxPct: null },
  })
  const t = lines.join("\n")
  assert.match(t, /You pay 0\.05 ETH/)
  assert.match(t, /37\.43%/)
  assert.match(t, /spot price/)
  assert.match(t, /type SWAP/)
  assert.match(t, /Max slippage is 1%/)
  assert.match(t, /BUSHID0TOADZ7 is unverified \(caution\)/)
  assert.match(t, /Warning: BUSHID0TOADZ7 has only \$753 liquidity\./)
  assert.match(t, /own wallet/)
  assert.match(explainSwapCard({ sell: { symbol: "ETH", amount: "1" }, buy: { symbol: "TOBY", amount: "9" }, priceImpactPct: -4, impactLevel: "warn" }).join(" "), /3% warning/)
  assert.match(explainSwapCard({ sell: { symbol: "ETH", amount: "1" }, buy: { symbol: "X", amount: "9" }, priceImpactPct: null, impactLevel: "unknown" }).join(" "), /could not be measured/)
})

test("route wires the canon prompt and new tools; old prompt text is gone", async () => {
  const src = await readFile(new URL("../app/api/toad-agent/route.ts", import.meta.url), "utf8")
  assert.match(src, /buildAgentPrompt\(canonPromptBlock\(\), EMOJI_RULES, buildAppGuide\(GAME_PLAY_RULE_LINES\)\)/)
  for (const t of ["getRiddleHint: tool(", "explainToken: tool(", "getPortfolioSummary: tool(", "searchLore: tool("]) assert.ok(src.includes(t), t)
  assert.doesNotMatch(src, /redistribution/)
  assert.doesNotMatch(src, /sacred leaf NFT/)
  assert.doesNotMatch(src, /riddle: \{ question: riddle\.riddle, answer/)
  const army = await readFile(new URL("../components/toad-agent-army-swap.tsx", import.meta.url), "utf8")
  assert.doesNotMatch(army, /x\.com\/toadgod1017/)
})
