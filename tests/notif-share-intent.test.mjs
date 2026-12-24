/** Notification tap -> riddle share modal survives the browser remount (legacy tree -> Privy tree). */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-notif-${process.pid}`)
const fixture = join(root, "node_modules/.cache-notif-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `export * from "test-root/lib/notif-share-intent";\n`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`, `--outfile=${fixture}`, "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
const m = createRequire(import.meta.url)(fixture)

const mem = new Map()
globalThis.sessionStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) }

const TAP = "?notif=daily&share=1&m=3&d=20777"

test("parses the daily tap URL used by Farcaster, Base and Web Push", () => {
  assert.deepEqual(m.parseNotifShareIntent(TAP, 1), { seed: 20777, at: 1 })
  assert.deepEqual(m.parseNotifShareIntent("?notif=daily&share=1", 1), { seed: null, at: 1 })
  assert.equal(m.parseNotifShareIntent("?notif=test", 1), null)
  assert.equal(m.parseNotifShareIntent("", 1), null)
})

test("intent survives a remount after the URL was cleaned, until the modal is closed", () => {
  m.clearNotifShareIntent()
  const t = 1_000_000
  // First mount: URL has the params; they are captured, then the URL is cleaned.
  assert.equal(m.captureNotifShareIntent(TAP, t), true)
  assert.equal(m.peekNotifShareIntent(t)?.seed, 20777)
  // Second mount (Privy tree): the URL is now clean, the intent is still there.
  assert.equal(m.captureNotifShareIntent("", t + 3000), false)
  assert.equal(m.peekNotifShareIntent(t + 3000)?.seed, 20777)
  // Closing the modal consumes it: no reopen on later mounts.
  m.clearNotifShareIntent()
  assert.equal(m.peekNotifShareIntent(t + 4000), null)
})

test("stale intents expire", () => {
  m.captureNotifShareIntent(TAP, 0)
  assert.equal(m.peekNotifShareIntent(m.INTENT_TTL_MS + 1), null)
  assert.equal(mem.size, 0)
})

test("page wires capture -> clean URL -> open, and close consumes; tap URLs use this flow", () => {
  const page = readFileSync(join(root, "app/page.tsx"), "utf8")
  const iCapture = page.indexOf("captureNotifShareIntent(window.location.search)")
  const iClean = page.indexOf('url.searchParams.delete("notif")')
  const iPeek = page.indexOf("const intent = peekNotifShareIntent()")
  assert.ok(iCapture > 0 && iCapture < iClean && iClean < iPeek)
  assert.match(page, /onClose=\{\(\) => \{\s*clearNotifShareIntent\(\)\s*setShowNotificationShare\(false\)/)
  const route = readFileSync(join(root, "app/api/daily-notifications/route.ts"), "utf8")
  assert.match(route, /return `\/\?notif=daily&share=1&m=\$\{messageIndex\}&d=\$\{dayNumber\}`/)
  // Web Push carries the same targetUrl; the service worker opens it on our origin.
  assert.match(route, /url: targetUrl/)
  assert.match(readFileSync(join(root, "public/sw.js"), "utf8"), /openWindow\(target\)/)
})

test("the push opt-in card stays out of the way of a notification-tap modal", () => {
  const prompt = readFileSync(join(root, "components/push/web-push-prompt.tsx"), "utf8")
  assert.match(prompt, /peekNotifShareIntent\(\)/)
  assert.match(prompt, /shareOpen \|\| gamePlaying \|\| peekNotifShareIntent\(\)/)
})
