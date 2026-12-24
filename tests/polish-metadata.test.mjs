import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

test("manifest uses the navy theme and no 'track' wording", () => {
  const m = JSON.parse(read("public/manifest.json"))
  assert.equal(m.theme_color, "#001F3F")
  assert.doesNotMatch(JSON.stringify(m), /track/i)
})

test("layout metadata has no placeholder verification, v0 generator or off-topic keywords", () => {
  const layout = read("app/layout.tsx")
  assert.doesNotMatch(layout, /your-google-verification-code/)
  assert.doesNotMatch(layout, /generator:\s*['"]v0\.app/)
  assert.doesNotMatch(layout, /"Coinbase"|"DeFi"/)
  assert.equal((layout.match(/name="viewport"/g) || []).length, 0, "viewport comes from the viewport export")
  assert.match(layout, /export const viewport/)
})

test("tracker-named public assets are gone and unreferenced", () => {
  for (const f of ["bushido-toad-tracker-hero.png", "bushido-toad-tracker-icon.png", "bushido-toad-tracker-logo.png", "bushido-toad-tracker-og.jpg", "toad-tracker-logo.png"]) {
    assert.equal(existsSync(new URL(`../public/${f}`, import.meta.url)), false, f)
  }
})

test("user agents are renamed", () => {
  for (const f of ["app/api/toad-agent/route.ts", "app/api/wallet-balances/route.ts"]) {
    assert.doesNotMatch(read(f), /ToadTracker\/1\.0/)
  }
})

test("community note and softened vault tagline", () => {
  const note = read("components/fan-note.tsx")
  assert.match(note, /Community made app/)
  assert.match(note, /@Bushid0toadz7/)
  assert.match(note, /https:\/\/x\.com\/Bushid0toadz7/)
  assert.doesNotMatch(read("lib/tobyworld-nfts.ts"), /Own a piece of the map/)
  assert.match(read("app/game/page.tsx"), /<FanNote/)
  assert.match(read("app/leaderboard/page.tsx"), /<FanNote/)
  assert.match(read("app/vault/page.tsx"), /<FanNote/)
})

test("game page keeps the gameplay preview and has a labelled back link", () => {
  const g = read("app/game/page.tsx")
  assert.match(g, /<video/)
  assert.match(g, /supertoby-toadgods-lore-trailer-20261224\.mp4/)
  assert.doesNotMatch(g, /Under construction/)
  assert.match(read("components/app-chrome.tsx"), /aria-label="Back to the main app"/)
})
