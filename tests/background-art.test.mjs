import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const component = readFileSync(join(root, "components/background-art.tsx"), "utf8")
const page = readFileSync(join(root, "app/page.tsx"), "utf8")

test("home page uses BackgroundArt instead of the old 80% veil and PNG", () => {
  assert.match(page, /<BackgroundArt \/>/)
  assert.doesNotMatch(page, /bg-leaf\.png/)
  assert.doesNotMatch(page, /bg-\[#001F3F\]\/80/)
})

test("background art serves WebP with a JPEG fallback and a 40% navy veil", () => {
  assert.match(component, /srcSet="\/images\/bg-leaf\.webp"/)
  assert.match(component, /type="image\/webp"/)
  assert.match(component, /src="\/images\/bg-leaf\.jpg"/)
  assert.match(component, /bg-\[#001F3F\]\/40/)
  assert.match(component, /pointer-events-none/)
  assert.match(component, /prefers-reduced-motion/)
  assert.match(component, /visibilitychange/)
  assert.match(component, /\/images\/sky-mask\.png/)
  assert.match(component, /GAIN = 0\.78/)
  assert.match(component, /YFRAC = 0\.60/)
  // same-origin assets only — no https: image or script URLs
  assert.doesNotMatch(component, /https?:\/\//)
})

test("carved leaf assets exist and the old PNG is still in the repo", () => {
  const images = join(root, "public/images")
  assert.equal(existsSync(join(images, "bg-leaf.webp")), true)
  assert.equal(existsSync(join(images, "bg-leaf.jpg")), true)
  assert.equal(existsSync(join(images, "bg-leaf.png")), true)
  assert.equal(existsSync(join(images, "sky-mask.png")), true)
  const webp = readFileSync(join(images, "bg-leaf.webp"))
  const jpg = readFileSync(join(images, "bg-leaf.jpg"))
  const png = readFileSync(join(images, "bg-leaf.png"))
  assert.ok(webp.length < jpg.length, "WebP should be lighter than the JPEG fallback")
  assert.ok(png.length > 0)
})

test("background art has no purple and keeps the gold/navy palette", () => {
  assert.doesNotMatch(component, /(purple|violet|fuchsia)-\d|#8a63d2/i)
  assert.match(component, /#001F3F/)
})
