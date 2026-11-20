import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync, statSync } from "node:fs"

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

test("BUSHID0TOADZ7 claim art is the current local coin image (no IPFS at runtime)", () => {
  const visuals = read("lib/token-visuals.ts")
  assert.match(visuals, /image: "\/tokens\/bushid0toadz7\.png"/)
  assert.doesNotMatch(visuals, /bushidotoadz\.png|ipfs/i)
  const file = new URL("../public/tokens/bushid0toadz7.png", import.meta.url)
  assert.ok(existsSync(file))
  assert.ok(statSync(file).size < 300_000, "art stays under ~300KB")
  // claim-image inlines the art as data:image/png, so the file must really be a PNG.
  assert.deepEqual([...readFileSync(file).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
  assert.equal(existsSync(new URL("../public/tokens/bushidotoadz.png", import.meta.url)), false, "old 'Tracker' art removed")
})

test("token logos use the same coin art, keyed by contract", () => {
  assert.match(read("components/token-logo.tsx"), /"0x28736234cb2d7b305ce07157f6bc07daca08f3b7": "\/tokens\/bushid0toadz7\.png"/)
})
