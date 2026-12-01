/** Palette rules: gold #e0b23a on navy #001F3F, Base blue #3B82F6, purple only for the Farcaster row. */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx|css)$/.test(name)) out.push(p)
  }
  return out
}
const files = [...walk(join(root, "app")), ...walk(join(root, "components"))]

test("no Coinbase blue #1652F0 / #2a66ff left in UI code", () => {
  const hits = files.filter((f) => /#1652f0|#2a66ff/i.test(readFileSync(f, "utf8")))
  assert.deepEqual(hits.map((f) => f.slice(root.length)), [])
})

test("no broken double-opacity Tailwind classes like border-[#x]/30/80", () => {
  const hits = files.filter((f) => /\[#[0-9a-fA-F]{6}\]\/\d+\/\d+/.test(readFileSync(f, "utf8")))
  assert.deepEqual(hits.map((f) => f.slice(root.length)), [])
})

test("purple only on the Farcaster row", () => {
  const hits = files.filter((f) => /(purple|violet|fuchsia)-\d|#8a63d2/i.test(readFileSync(f, "utf8")))
  // Both are Farcaster rows (wallet picker and the "Open in Farcaster" chip row).
  assert.deepEqual(hits.map((f) => f.slice(root.length)).sort(), ["components/open-in-app-chip.tsx", "components/wallet/wallet-picker.tsx"])
})

test("agent chat bubbles and send button are navy text on gold (readable)", () => {
  const chat = readFileSync(join(root, "components/toad-agent-chat.tsx"), "utf8")
  assert.doesNotMatch(chat, /bg-\[#e0b23a\][^"]*text-zinc-950/)
  assert.match(chat, /bg-\[#e0b23a\] px-4 py-2\.5 text-\[#001F3F\]/)
})
