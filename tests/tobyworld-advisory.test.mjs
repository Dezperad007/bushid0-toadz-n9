// Swap-screen advisory for Tobyworld assets: exact archived words, contract matching, one flag.
import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { TOBYWORLD_ADVISORY, TOBYWORLD_ASSET_ADDRESSES, isTobyworldAsset, showTobyworldAdvisory } from "../lib/tobyworld-advisory.ts"

const posts = JSON.parse(await readFile(new URL("./fixtures/lore-canon-posts.json", import.meta.url), "utf8"))
const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

test("advisory text is exactly the stored lore_posts text, labeled as an archived post", () => {
  const a = TOBYWORLD_ADVISORY
  assert.equal(a.active, true)
  assert.equal(a.label, "@toadgod1017 · archived post · Oct 29, 2026")
  for (const p of a.posts) {
    const row = posts[p.rowId]
    assert.ok(row, `row ${p.rowId} in fixture`)
    assert.equal(row.handle, "toadgod1017")
    assert.equal(row.postId, p.postId)
    assert.equal(row.date, a.date)
    assert.equal(p.text, row.text, `row ${p.rowId} text must be verbatim`)
  }
  for (const e of a.excerpts) assert.ok(a.posts.some((p) => p.text.includes(e)), `excerpt not verbatim: ${e}`)
})

test("matches TOBY / TABOSHI / PATIENCE by contract, never by ticker", async () => {
  const base = await read("lib/base-tokens.ts")
  for (const addr of Object.keys(TOBYWORLD_ASSET_ADDRESSES)) assert.match(base.toLowerCase(), new RegExp(addr))
  assert.equal(isTobyworldAsset("0xB8D98A102B0079B69FFBC760C8D857A31653E56E"), true)
  assert.equal(isTobyworldAsset("0x3a1a33cf4553db61f0db2c1e1721cd480b02789f"), true)
  assert.equal(isTobyworldAsset("0x6D96f18F00B815B2109A3766E79F6A7aD7785624"), true)
  assert.equal(isTobyworldAsset("TOBY"), false)
  assert.equal(isTobyworldAsset("0x28736234cb2d7b305ce07157f6bc07daca08f3b7"), false)
  assert.equal(isTobyworldAsset("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"), false)
  assert.equal(isTobyworldAsset(null), false)
  assert.equal(showTobyworldAdvisory("0xb8d98a102b0079b69ffbc760c8d857a31653e56e"), true)
})

test("advisory is on all three swap surfaces, informational only, no link, no banned words or purple", async () => {
  const comp = await read("components/agent/tobyworld-advisory.tsx")
  assert.doesNotMatch(comp, /x\.com|href=/)
  assert.doesNotMatch(comp, /disabled|typed|SWAP/)
  assert.match(comp, /Learn more/)
  assert.match(comp, /showTobyworldAdvisory/)
  assert.doesNotMatch(comp, /purple|violet|#8A63D2|\b(tracker|dice|rolls?)\b|🎲/i)
  for (const [file, prop] of [
    ["components/toad-agent-trade.tsx", "toToken.address"],
    ["components/agent/swap-confirm-card.tsx", "data.buy.address"],
    ["components/toad-agent-army-swap.tsx", "TARGETS[target].address"],
  ]) {
    const src = await read(file)
    assert.ok(src.includes(`<TobyworldAdvisory buyAddress={${prop}}`), `${file} renders the advisory`)
  }
})

test("header advisory info button reuses the same content source in all three placements", async () => {
  const btn = await read("components/agent/advisory-info-button.tsx")
  const content = await read("components/agent/tobyworld-advisory.tsx")
  assert.match(btn, /import \{ TOBYWORLD_ADVISORY \} from "@\/lib\/tobyworld-advisory"/)
  assert.match(btn, /import \{ TobyworldAdvisoryContent \} from "@\/components\/agent\/tobyworld-advisory"/)
  assert.match(btn, /<TobyworldAdvisoryContent /)
  assert.match(btn, /aria-label="Advisory"/)
  assert.match(btn, /h-8 w-8/)
  assert.match(btn, /#e0b23a/)
  assert.match(btn, /keydown/)
  assert.match(btn, /Escape/)
  assert.match(btn, /pointerdown/)
  assert.match(btn, /zIndex: 10000/)
  assert.doesNotMatch(btn, /purple|violet|#8A63D2|#7[Cc]3[Aa][Ee][Dd]/i)
  assert.doesNotMatch(btn, /x\.com|IMPORTANT:|pause any buying/)
  assert.match(content, /a\.excerpts\.map/)
  assert.match(content, /a\.posts\.map/)
  assert.match(content, /a\.label/)
  assert.match(content, /Learn more/)
  assert.doesNotMatch(content, /x\.com|href=/)
  for (const file of [
    "components/wallet/wallet-corner.tsx",
    "components/toad-agent-chat.tsx",
    "components/toad-agent-army-swap.tsx",
  ]) {
    const src = await read(file)
    assert.match(src, /import \{ AdvisoryInfoButton \} from "@\/components\/agent\/advisory-info-button"/)
    assert.ok(src.includes("<AdvisoryInfoButton"), `${file} renders AdvisoryInfoButton`)
  }
})
