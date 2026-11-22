/** Daily notification -> Telegram group: message builder (HTML escaping, photo vs text, button, no answer). */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-telegram-${process.pid}`)
const fixture = join(root, "node_modules/.cache-telegram-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `export * from "test-root/lib/telegram-daily";\nexport * from "test-root/lib/toby-lore";\n`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`, `--outfile=${fixture}`, "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
const m = createRequire(import.meta.url)(fixture)

const target = "https://bushidotoadz.world/?notif=daily&share=1&m=3&d=20779"
const riddle = { id: "x", title: "A <b> & Title", emoji: "🌊", riddle: "Is 1 < 2 & 3 > 2?", answer: "SECRET-ANSWER" }
const message = { title: "Toads & <ponds>", body: "patience > haste" }

test("escapes HTML and never includes the answer", () => {
  const post = m.buildTelegramDailyPost({ chatId: "-1", message, riddle, targetUrl: target })
  const text = post.payload.text
  assert.equal(post.method, "sendMessage")
  assert.equal(post.payload.parse_mode, "HTML")
  assert.match(text, /<b>Toads &amp; &lt;ponds&gt;<\/b>\npatience &gt; haste/)
  assert.match(text, /Is 1 &lt; 2 &amp; 3 &gt; 2\?/)
  assert.ok(!text.includes("SECRET-ANSWER"))
  assert.ok(!/<(?!\/?(b|i)>)/.test(text), "only <b>/<i> tags")
})

test("uses sendPhoto for https art, with the daily tap URL as the inline button", () => {
  const post = m.buildTelegramDailyPost({ chatId: "-1004444354196", message, riddle, targetUrl: target, imageUrl: "https://bushidotoadz.world/riddles/the-mist.jpg" })
  assert.equal(post.method, "sendPhoto")
  assert.equal(post.payload.photo, "https://bushidotoadz.world/riddles/the-mist.jpg")
  assert.equal(post.payload.chat_id, "-1004444354196")
  assert.deepEqual(post.payload.reply_markup.inline_keyboard[0][0], { text: "⛩️ solve it beneath the torii", url: target })
  assert.ok(Array.from(post.payload.caption).length <= 1024)
  assert.equal(m.buildTelegramDailyPost({ chatId: "-1", message, riddle, targetUrl: target, imageUrl: "/riddles/a.jpg" }).method, "sendMessage")
})

test("optional preface is the escaped first line", () => {
  const post = m.buildTelegramDailyPost({ chatId: "-1", message, riddle, targetUrl: target, preface: "test <post>" })
  assert.ok(post.payload.text.startsWith("<i>test &lt;post&gt;</i>\n\n"))
})

test("every real daily message + riddle fits a photo caption", () => {
  for (const msg of m.DAILY_MESSAGES) for (const r of m.LORE_RIDDLES) {
    const post = m.buildTelegramDailyPost({ chatId: "-1", message: msg, riddle: r, targetUrl: target, imageUrl: "https://a.test/x.jpg" })
    assert.ok(Array.from(post.payload.caption).length <= 1024)
    assert.ok(post.payload.caption.includes(m.escapeTelegramHtml(r.riddle)), r.id)
  }
})

test("sender without a token fails soft", async () => {
  const r = await m.sendTelegramDailyPost({ method: "sendMessage", payload: {} }, undefined)
  assert.deepEqual(r, { ok: false, error: "TELEGRAM_BOT_TOKEN not set" })
})
