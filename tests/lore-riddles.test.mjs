/** Riddle pool: unique ids, copy rules, art files exist, and the daily walk covers the pool. */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-riddles-${process.pid}`)
const fixture = join(root, "node_modules/.cache-riddles-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `export * from "test-root/lib/toby-lore";\n`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`, `--outfile=${fixture}`, "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
const m = createRequire(import.meta.url)(fixture)
const R = m.LORE_RIDDLES

test("riddle ids, titles and emojis are unique, and copy follows the rules", () => {
  assert.ok(R.length > m.LEGACY_RIDDLE_COUNT)
  for (const key of ["id", "title", "emoji"]) assert.equal(new Set(R.map((r) => r[key])).size, R.length, key)
  for (const r of R) {
    assert.match(r.id, /^[a-z0-9-]+$/)
    const text = `${r.title} ${r.riddle} ${r.answer} ${r.emoji}`.toLowerCase()
    assert.doesNotMatch(text, /\b(dice|roll|rolls|rolled|tracker)\b/, r.id)
    for (const banned of ["🎲", "🐸"]) assert.ok(!text.includes(banned), `${r.id}: ${banned}`)
  }
})

test("every mapped riddle image exists and points at a known riddle", () => {
  for (const [id, file] of Object.entries(m.RIDDLE_IMAGE_FILES)) {
    assert.ok(m.findRiddle(id), id)
    assert.ok(existsSync(join(root, "public/riddles", file)), file)
  }
  for (const r of R) assert.match(m.riddleImageUrl(r, "https://x.test"), /^https:\/\/x\.test\//)
})

test("days before the cutover keep the original 12-riddle walk", () => {
  // Pinned from the 12-riddle build that is live in production.
  assert.equal(m.pickDailyRiddle(20777).riddle.id, "bushido-code")
  assert.equal(m.pickDailyRiddle(20778).riddle.id, "patience")
  for (let d = 20000; d < m.RIDDLE_POOL_CUTOVER_DAY; d++) assert.ok(m.pickDailyRiddle(d).index < m.LEGACY_RIDDLE_COUNT)
})

test("from the cutover, each riddle appears exactly once per pool-length days", () => {
  const n = R.length
  for (const start of [m.RIDDLE_POOL_CUTOVER_DAY, m.RIDDLE_POOL_CUTOVER_DAY + 17, 30000]) {
    const seen = new Set()
    for (let d = start; d < start + n; d++) seen.add(m.pickDailyRiddle(d).index)
    assert.equal(seen.size, n)
  }
  // No original riddle comes back right after the switch.
  for (let d = m.RIDDLE_POOL_CUTOVER_DAY; d < m.RIDDLE_POOL_CUTOVER_DAY + (n - m.LEGACY_RIDDLE_COUNT); d++) {
    assert.ok(m.pickDailyRiddle(d).index >= m.LEGACY_RIDDLE_COUNT, String(d))
  }
})
