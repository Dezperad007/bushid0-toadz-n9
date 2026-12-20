/** Riddle share pages: own canonical, X site tags, image alt, and crawlable card images. */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

test("riddle share metadata uses the riddle URL, X account, image alt, and matching Farcaster tags", () => {
  const page = read("app/share/riddle/[id]/page.tsx")
  assert.match(page, /alternates: \{ canonical: pageUrl \}/)
  assert.match(page, /url: pageUrl/)
  assert.match(page, /site: "@Bushid0toadz7"/)
  assert.match(page, /alt/)
  assert.match(page, /fc:miniapp/)
  assert.match(page, /fc:frame/)
  assert.match(page, /"fc:frame:image": imageUrl/)
  assert.doesNotMatch(page, /canonical: baseUrl/)
})

test("riddle card images stay on public paths Twitterbot can fetch", () => {
  const lore = read("lib/toby-lore.ts")
  const robots = read("app/robots.ts")
  assert.match(lore, /\/riddles\//)
  assert.match(lore, /bushido-toadz-og\.jpg/)
  assert.doesNotMatch(lore, /riddleImageUrl[\s\S]{0,200}\/api\//)
  assert.match(robots, /allow: \["\/", \.\.\.claimCards\]/)
  assert.match(robots, /const closed = \["\/api\/", "\/admin"\]/)
  assert.doesNotMatch(robots, /Disallow: \["\/riddles/)
})
