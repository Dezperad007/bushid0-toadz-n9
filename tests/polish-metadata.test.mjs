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

test("fan-made note and softened vault tagline", () => {
  assert.match(read("components/fan-note.tsx"), /not affiliated with Tobyworld/)
  assert.doesNotMatch(read("lib/tobyworld-nfts.ts"), /Own a piece of the map/)
})

test("game page no longer embeds the video thumbnail and has a labelled back link", () => {
  const g = read("app/game/page.tsx")
  assert.doesNotMatch(g, /<video/)
  assert.doesNotMatch(g, /Under construction/)
  assert.match(g, /aria-label="Back to the main app"/)
})
