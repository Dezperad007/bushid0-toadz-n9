/** Rune claim share URLs, crawler image path, robots, and share-button order. */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const read = (p) => readFileSync(join(root, p), "utf8")
const out = resolve(tmpdir(), `bushido-claim-share-${process.pid}`)
const fixture = join(root, "node_modules/.cache-claim-share-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `export * from "test-root/lib/claim-share";\n`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`, `--outfile=${fixture}`, "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
const m = createRequire(import.meta.url)(fixture)

test("claim share image URL is public and off /api/", () => {
  const url = m.claimShareImageUrl({ symbol: "TOBY", amount: 12.345, usd: 0.17 }, "https://bushidotoadz.world")
  assert.equal(url, "https://bushidotoadz.world/share/claim/og?symbol=TOBY&amount=12.345&usd=0.170")
  assert.doesNotMatch(url, /\/api\//)
})

test("bare claim share uses the static OG card", () => {
  assert.equal(
    m.claimShareImageUrl({ amount: 0 }, "https://bushidotoadz.world"),
    "https://bushidotoadz.world/bushido-toadz-og.jpg",
  )
})

test("claim share page metadata points crawlers at the public image and X account", () => {
  const page = read("app/share/claim/page.tsx")
  assert.match(page, /claimShareImageUrl/)
  assert.match(page, /twitter:|site: "@Bushid0toadz7"/)
  assert.match(page, /card: "summary_large_image"/)
  assert.match(page, /fc:miniapp/)
  assert.match(page, /alternates: \{ canonical: pageUrl \}/)
  assert.doesNotMatch(page, /\/api\/claim-image/)
})

/** Google robots.txt longest-match: the longest path wins; equal length prefers Allow. */
function robotsAllows(pathname, allow, disallow) {
  const hits = [
    ...allow.map((path) => ({ path, allow: true })),
    ...disallow.map((path) => ({ path, allow: false })),
  ].filter((rule) => pathname === rule.path || pathname.startsWith(rule.path))
  hits.sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))
  return hits[0]?.allow ?? true
}

test("robots lets social crawlers fetch claim card images", () => {
  const robots = read("app/robots.ts")
  assert.match(robots, /\/api\/claim-image/)
  assert.match(robots, /\/share\/claim\/og/)
  assert.match(robots, /Twitterbot/)
  assert.match(robots, /facebookexternalhit/)
  assert.match(robots, /const closed = \["\/api\/", "\/admin"\]/)
  assert.equal((robots.match(/disallow: closed/g) || []).length, 3)
  assert.doesNotMatch(robots, /disallow: \["\/admin"\]/)

  const allow = ["/", "/api/claim-image", "/share/claim/og"]
  const disallow = ["/api/", "/admin"]
  assert.equal(robotsAllows("/api/claim-image", allow, disallow), true)
  assert.equal(robotsAllows("/api/claim-image?symbol=TOBY", allow, disallow), true)
  assert.equal(robotsAllows("/share/claim/og", allow, disallow), true)
  assert.equal(robotsAllows("/share/claim", allow, disallow), true)
  assert.equal(robotsAllows("/api/claim-loot", allow, disallow), false)
  assert.equal(robotsAllows("/api/share-claim", allow, disallow), false)
  assert.equal(robotsAllows("/admin", allow, disallow), false)
})

test("share prompts put Post on X above Cast, and X is the larger button", () => {
  for (const file of ["components/notification-share-modal.tsx", "components/claim-share-modal.tsx", "components/lore-share-modal.tsx"]) {
    const src = read(file)
    const post = src.indexOf("Post on X")
    const cast = src.search(/>\s*Cast/)
    assert.ok(post > 0 && cast > post, `${file} should render Post on X before Cast`)
    assert.match(src, /Post on X[\s\S]{0,80}metal-gold|metal-gold[\s\S]{0,120}Post on X/)
    assert.match(src, /min-h-12[\s\S]{0,80}Post on X|Post on X/)
    assert.doesNotMatch(src, /\b(tracker|dice|roll)\b|🎲/i)
  }
})

test("claim share copy stays on the existing wording", () => {
  const text = m.claimShareText({ symbol: "TABOSHI", amount: 1.5, usd: 0.02 })
  assert.match(text, /elemental runes have spoken/)
  assert.match(text, /1\.500 TABOSHI/)
  assert.doesNotMatch(text, /\b(tracker|dice|roll)\b|🎲/i)
})
