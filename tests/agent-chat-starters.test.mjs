import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

test("chat starter cards stay short, ecosystem-focused, and free of BRETT", async () => {
  const src = await readFile(new URL("../components/toad-agent-chat.tsx", import.meta.url), "utf8")
  const block = src.slice(src.indexOf("const CAPABILITIES"), src.indexOf("const QUICK_ASKS"))
  const cards = [...block.matchAll(/label:\s*"([^"]+)"[\s\S]*?prompts:\s*\[([^\]]+)\]/g)].map(([, label, raw]) => ({
    label,
    prompts: [...raw.matchAll(/"([^"]+)"/g)].map((m) => m[1]),
  }))
  assert.ok(cards.length >= 1 && cards.length <= 4, `expected 1–4 cards, got ${cards.length}`)
  const all = cards.flatMap((c) => c.prompts)
  for (const c of cards) {
    assert.ok(c.prompts.length >= 2 && c.prompts.length <= 4, `${c.label} should have 2–4 chips`)
  }
  for (const p of all) {
    assert.ok(p.length <= 26, `chip too long for 390px: ${p}`)
    assert.doesNotMatch(p, /brett/i)
    assert.doesNotMatch(p, /tracker|dice|\broll\b|🎲/i)
  }
  assert.doesNotMatch(block, /brett/i)
  assert.ok(all.some((p) => /TOBY/i.test(p)))
  assert.ok(all.some((p) => /PATIENCE/i.test(p)))
  assert.ok(all.some((p) => /TABOSHI/i.test(p)))
  assert.ok(all.some((p) => /BUSHID0TOADZ7/i.test(p)))
  // Swap setup must not sound like it auto-executes.
  const swapish = all.filter((p) => /swap|set up/i.test(p))
  assert.ok(swapish.length >= 1)
  for (const p of swapish) assert.match(p, /set up/i)
  // Wallet tab already covers a wallet overview.
  assert.ok(!all.some((p) => /show my wallet/i.test(p)))
  const quick = src.slice(src.indexOf("const QUICK_ASKS"), src.indexOf("export function ToadAgentChat"))
  assert.doesNotMatch(quick, /brett|show my wallet/i)
})
