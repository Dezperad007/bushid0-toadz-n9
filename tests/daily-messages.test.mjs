/** Daily notification copy: channel limits, banned words, and Tobyworld symbol rules. */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-daily-messages-${process.pid}`)
const fixture = join(root, "node_modules/.cache-daily-messages-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `export * from "test-root/lib/toby-lore";\n`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`, `--outfile=${fixture}`, "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
const m = createRequire(import.meta.url)(fixture)

test("every daily message fits Neynar and Base title/body limits", () => {
  assert.equal(m.DAILY_MESSAGES.length, 84)
  for (const msg of m.DAILY_MESSAGES) {
    assert.ok(Array.from(msg.title).length <= 30, `title too long: ${msg.title}`)
    assert.ok(Array.from(msg.body).length <= 128, `body too long: ${msg.title}`)
  }
})

test("daily messages and riddles follow copy rules and do not call patience a leaf", () => {
  const entries = [
    ...m.DAILY_MESSAGES.map((msg) => ({ id: msg.title, text: `${msg.title} ${msg.body}` })),
    ...m.LORE_RIDDLES.map((r) => ({ id: r.id, text: `${r.title} ${r.riddle} ${r.answer} ${r.emoji}` })),
  ]
  for (const { id, text } of entries) {
    const lower = text.toLowerCase()
    assert.doesNotMatch(lower, /\b(dice|roll|rolls|rolled|tracker)\b/, id)
    assert.ok(!text.includes("🎲"), `${id}: dice emoji`)
    assert.doesNotMatch(lower, /patience is the leaf/, id)
    assert.doesNotMatch(lower, /the leaf that never withers/, id)
    assert.doesNotMatch(lower, /wither for the hasty/, id)
  }
  const patience = m.LORE_RIDDLES.find((r) => r.id === "patience")
  assert.equal(patience.emoji, "🔺")
  assert.doesNotMatch(patience.riddle.toLowerCase(), /\b(leaf|wither|bloom)\b/)
})
