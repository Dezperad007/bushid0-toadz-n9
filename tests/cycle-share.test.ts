import assert from "node:assert/strict"
import test from "node:test"
import {
  cycleShareDescription,
  cycleShareImageAlt,
  cycleShareImagePath,
  cycleShareImageUrl,
  cycleShareTitle,
  cycleShareUrl,
  cycleXIntentUrl,
  parseCycleShareEvent,
} from "../lib/tournament-cycles.ts"

const BASE = "https://bushidotoadz.world"

test("cycle share events parse and fall back to start", () => {
  assert.equal(parseCycleShareEvent("start"), "start")
  assert.equal(parseCycleShareEvent("reminder"), "reminder")
  assert.equal(parseCycleShareEvent("end"), "end")
  assert.equal(parseCycleShareEvent("daily"), "start")
})

test("X intent URLs and share metadata exist for start, reminder, and end", () => {
  for (const event of ["start", "reminder", "end"] as const) {
    const shareUrl = cycleShareUrl(1, event, BASE)
    const intent = cycleXIntentUrl(1, event, BASE)
    const title = cycleShareTitle(1, event)
    const description = cycleShareDescription(1, event)
    const image = cycleShareImageUrl(1, event, BASE)

    assert.equal(shareUrl, `${BASE}/share/cycle/1?event=${event}`)
    assert.match(intent, /^https:\/\/x\.com\/intent\/tweet\?/)
    assert.equal(new URL(intent).searchParams.get("url"), shareUrl)
    assert.match(decodeURIComponent(new URL(intent).searchParams.get("text") || ""), new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    assert.ok(title.length > 0)
    assert.ok(description.length > 0)
    assert.match(title, /Cycle 1 Gi/)
    assert.match(description, /Toad Hoard/)
    assert.match(decodeURIComponent(new URL(intent).searchParams.get("text") || ""), /Toad Hoard/)
    assert.match(decodeURIComponent(new URL(intent).searchParams.get("text") || ""), /Cycle 1 Gi/)
    assert.doesNotMatch(description, /\bpot\b/i)
    assert.equal(cycleShareImagePath(1, event), `/images/cycles/cycle-1-${event}.jpg`)
    assert.equal(image, `${BASE}/images/cycles/cycle-1-${event}.jpg`)
    assert.doesNotMatch(image, /\/api\//)
  }

  assert.equal(cycleShareTitle(1, "start"), "The Mist Parts — Cycle 1 Gi Begins")
  assert.equal(cycleShareTitle(1, "reminder"), "The Pond Ripples — Cycle 1 Gi Rolls On")
  assert.equal(cycleShareTitle(1, "end"), "The Waters Still — Cycle 1 Gi Is Sealed")
  assert.match(cycleShareImageAlt(1, "start"), /Kano-school gold-leaf samurai folding screen/)
  assert.match(cycleShareImageAlt(1, "reminder"), /Sumi-e ink and gold-leaf shinobi/)
  assert.match(cycleShareImageAlt(1, "end"), /Kano-school gold-leaf samurai folding screen/)
  assert.doesNotMatch(cycleShareImageAlt(1, "start"), /indigo scroll|koi pond|stone lantern/i)
  assert.doesNotMatch(cycleShareImageAlt(1, "reminder"), /indigo scroll|koi pond|stone lantern/i)
  assert.doesNotMatch(cycleShareImageAlt(1, "end"), /indigo scroll|koi pond|stone lantern/i)
})
