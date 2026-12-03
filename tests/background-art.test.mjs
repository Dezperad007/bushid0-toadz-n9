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

test("background art plays the E7 video over a WebP/JPEG poster with a 40% navy veil", () => {
  assert.match(component, /\/video\/bg-leaf-e7\.mp4/)
  assert.match(component, /\/video\/bg-leaf-e7-720\.mp4/)
  assert.match(component, /srcSet=\{POSTER_WEBP\}/)
  assert.match(component, /type="image\/webp"/)
  assert.match(component, /muted loop playsInline/)
  assert.match(component, /bg-\[#001F3F\]\/40/)
  assert.match(component, /pointer-events-none/)
  assert.match(component, /prefers-reduced-motion/)
  assert.match(component, /visibilitychange/)
  assert.match(component, /const BG_OBJECT_POSITION = "92% 50%"/)
  assert.match(component, /const BG_OBJECT_POSITION_DESKTOP = "92% 42%"/)
  assert.match(component, /object-fit:cover/)
  assert.match(component, /object-position:\$\{BG_OBJECT_POSITION\}/)
  assert.match(component, /object-position:\$\{BG_OBJECT_POSITION_DESKTOP\}/)
  assert.match(component, /min-aspect-ratio:1\/1/)
  assert.match(component, /min-width:1024px/)
  assert.doesNotMatch(component, /bg-art-fill/)
  // same-origin assets only: no https: image, video or script URLs
  assert.doesNotMatch(component, /https?:\/\//)
})

test("background art assets exist and the old stills are still in the repo", () => {
  const images = join(root, "public/images")
  const video = join(root, "public/video")
  for (const f of ["bg-leaf-e7.webp", "bg-leaf-e7.jpg", "bg-leaf.webp", "bg-leaf.jpg", "bg-leaf.png"]) {
    assert.equal(existsSync(join(images, f)), true, f)
  }
  const webp = readFileSync(join(images, "bg-leaf-e7.webp"))
  const jpg = readFileSync(join(images, "bg-leaf-e7.jpg"))
  assert.ok(webp.length < jpg.length, "WebP poster should be lighter than the JPEG fallback")
  const desk = readFileSync(join(video, "bg-leaf-e7.mp4"))
  const mob = readFileSync(join(video, "bg-leaf-e7-720.mp4"))
  assert.ok(desk.length < 3.2 * 1024 * 1024, "desktop clip under 3.2 MB")
  assert.ok(mob.length < 1.5 * 1024 * 1024, "mobile clip under 1.5 MB")
})

test("background art has no purple and keeps the gold/navy palette", () => {
  assert.doesNotMatch(component, /(purple|violet|fuchsia)-\d|#8a63d2/i)
  assert.match(component, /#001F3F/)
})
