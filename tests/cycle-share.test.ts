import assert from "node:assert/strict"
import test from "node:test"
import {
  cycleReminderArtVariant,
  cycleShareDescription,
  cycleShareImageAlt,
  cycleShareImagePath,
  cycleShareImageUrl,
  cycleShareTitle,
  cycleShareUrl,
  cycleCastComposeUrl,
  cycleCastText,
  cycleFullShareText,
  cycleShareText,
  cycleXIntentUrl,
  defaultCycle1,
  parseCycleShareArtVariant,
  parseCycleShareEvent,
} from "../lib/tournament-cycles.ts"

const BASE = "https://bushidotoadz.world"

test("cycle share events parse and fall back to start", () => {
  assert.equal(parseCycleShareEvent("start"), "start")
  assert.equal(parseCycleShareEvent("reminder"), "reminder")
  assert.equal(parseCycleShareEvent("end"), "end")
  assert.equal(parseCycleShareEvent("countdown"), "countdown")
  assert.equal(parseCycleShareEvent("countdown1"), "countdown1")
  assert.equal(parseCycleShareEvent("gate"), "gate")
  assert.equal(parseCycleShareEvent("daily"), "start")
})

test("X intent URLs and share metadata exist for start, reminder, and end", () => {
  for (const event of ["start", "reminder", "end"] as const) {
    const art = event === "reminder" ? 1 : undefined
    const shareUrl = cycleShareUrl(1, event, BASE, art)
    const intent = cycleXIntentUrl(1, event, BASE, art)
    const shortIntent = cycleXIntentUrl(1, event, BASE, art, "short")
    const title = cycleShareTitle(1, event)
    const description = cycleShareDescription(1, event)
    const image = cycleShareImageUrl(1, event, BASE, art)

    assert.equal(shareUrl, event === "reminder" ? `${BASE}/share/cycle/1?event=reminder&art=1` : `${BASE}/share/cycle/1?event=${event}`)
    assert.match(intent, /^https:\/\/x\.com\/intent\/tweet\?/)
    assert.equal(new URL(intent).searchParams.get("url"), shareUrl)
    const xText = decodeURIComponent(new URL(intent).searchParams.get("text") || "")
    const shortText = decodeURIComponent(new URL(shortIntent).searchParams.get("text") || "")
    assert.equal(xText, `${title}\n\n${description}`)
    assert.ok(shortText.length + 1 + 23 <= 280)
    assert.ok(title.length > 0)
    assert.ok(description.length > 0)
    assert.match(title, /Cycle 1 Gi/)
    assert.match(description, /Toad Hoard/)
    assert.match(xText, /Toad Hoard/)
    assert.match(xText, /Cycle 1 Gi/)
    assert.doesNotMatch(description, /\bpot\b/i)
    assert.equal(cycleShareImagePath(1, event, art), `/images/cycles/cycle-1-${event}.jpg`)
    assert.equal(image, `${BASE}/images/cycles/cycle-1-${event}.jpg`)
    assert.doesNotMatch(image, /\/api\//)
  }

  assert.equal(cycleShareTitle(1, "start"), "The Mist Parts — Cycle 1 Gi Begins")
  assert.equal(cycleShareTitle(1, "reminder"), "The Pond Ripples — Cycle 1 Gi Rolls On")
  assert.equal(cycleShareTitle(1, "end"), "The Waters Still — Cycle 1 Gi Is Sealed")
  assert.match(cycleShareImageAlt(1, "start"), /Shrine Bridge Charge/)
  assert.match(cycleShareImageAlt(1, "reminder", 1), /Sumi-e ink and gold-leaf shinobi/)
  assert.match(cycleShareImageAlt(1, "reminder", 2), /War Drums and Banners/)
  assert.match(cycleShareImageAlt(1, "end"), /Kano-school gold-leaf samurai folding screen/)
  assert.doesNotMatch(cycleShareImageAlt(1, "start"), /indigo scroll|koi pond|stone lantern|Kano-school/i)
  assert.doesNotMatch(cycleShareImageAlt(1, "reminder", 1), /indigo scroll|koi pond|stone lantern/i)
  assert.doesNotMatch(cycleShareImageAlt(1, "end"), /indigo scroll|koi pond|stone lantern/i)
})

test("Cycle 1 Gi weekly reminder art alternates by cycle week and honors art/variant params", () => {
  const cycle1 = defaultCycle1(2027)
  const start = Date.parse(cycle1.startsAt)
  const week = 7 * 24 * 60 * 60 * 1000

  assert.equal(parseCycleShareArtVariant("2"), 2)
  assert.equal(parseCycleShareArtVariant("1"), 1)
  assert.equal(cycleReminderArtVariant(1, { now: start, startsAt: cycle1.startsAt }), 1)
  assert.equal(cycleReminderArtVariant(1, { now: start + week, startsAt: cycle1.startsAt }), 1)
  assert.equal(cycleReminderArtVariant(1, { now: start + 2 * week, startsAt: cycle1.startsAt }), 2)
  assert.equal(cycleReminderArtVariant(1, { variant: "2", now: start, startsAt: cycle1.startsAt }), 2)
  assert.equal(cycleShareImagePath(1, "reminder", 1), "/images/cycles/cycle-1-reminder.jpg")
  assert.equal(cycleShareImagePath(1, "reminder", 2), "/images/cycles/cycle-1-reminder-2.jpg")
  assert.equal(cycleShareImagePath(1, "start"), "/images/cycles/cycle-1-start.jpg")
  assert.equal(cycleShareUrl(1, "reminder", BASE, 2), `${BASE}/share/cycle/1?event=reminder&art=2`)
  assert.equal(new URL(cycleXIntentUrl(1, "reminder", BASE, 2)).searchParams.get("url"), `${BASE}/share/cycle/1?event=reminder&art=2`)
})

test("Cycle 1 Gi countdown and gate share cards use the one-off art and X intents", () => {
  for (const event of ["countdown", "gate"] as const) {
    const shareUrl = cycleShareUrl(1, event, BASE)
    const intent = cycleXIntentUrl(1, event, BASE)
    const shortIntent = cycleXIntentUrl(1, event, BASE, undefined, "short")
    const title = cycleShareTitle(1, event)
    const description = cycleShareDescription(1, event)
    const image = cycleShareImageUrl(1, event, BASE)

    assert.equal(shareUrl, `${BASE}/share/cycle/1?event=${event}`)
    assert.equal(new URL(intent).searchParams.get("url"), shareUrl)
    const xText = decodeURIComponent(new URL(intent).searchParams.get("text") || "")
    const shortText = decodeURIComponent(new URL(shortIntent).searchParams.get("text") || "")
    assert.equal(xText, `${title}\n\n${description}`)
    assert.ok(shortText.length + 1 + 23 <= 280)
    assert.match(shortText, /Cycle 1 Gi/)
    assert.match(title, /Cycle 1 Gi/)
    assert.ok(description.length > 0)
    assert.equal(
      cycleShareImagePath(1, event),
      event === "countdown" ? "/images/cycles/cycle-1-countdown.jpg" : "/images/cycles/cycle-1-gate-opens.jpg",
    )
    assert.equal(image, `${BASE}${cycleShareImagePath(1, event)}`)
  }

  assert.equal(cycleShareTitle(1, "countdown"), "3 Days Remain — Cycle 1 Gi Draws Near")
  assert.match(cycleShareDescription(1, "countdown"), /Dec 31, 7 PM ET \(00:00 UTC\)/)
  assert.match(cycleShareDescription(1, "countdown"), /third sun rises over the rope-sealed torii/)
  assert.match(cycleShareDescription(1, "countdown"), /3 days/)
  assert.doesNotMatch(cycleShareDescription(1, "countdown"), /2027-01-01|golden 3 still seals/)
  assert.equal(cycleShareTitle(1, "gate"), "Cycle 1 Gi Begins — The Gate of 義 Opens")
  assert.match(cycleShareDescription(1, "gate"), /Toad Hoard/)
  assert.match(cycleShareDescription(1, "gate"), /義 means righteousness/)
  assert.match(cycleShareDescription(1, "gate"), /\$111\.11/)
  assert.doesNotMatch(cycleShareDescription(1, "gate"), /torii bursts|Tobys charge/)
  assert.match(cycleShareImageAlt(1, "countdown"), /3 DAYS/)
  assert.match(cycleShareImageAlt(1, "countdown"), /risograph travel poster/)
  assert.doesNotMatch(cycleShareImageAlt(1, "countdown"), /Stained-glass/)
  assert.match(cycleShareImageAlt(1, "gate"), /CYCLE 1 · GI BEGINS/)
})

test("Cycle 1 Gi one-day countdown share card uses countdown1 art and readable start time", () => {
  const shareUrl = cycleShareUrl(1, "countdown1", BASE)
  const intent = cycleXIntentUrl(1, "countdown1", BASE)
  const shortIntent = cycleXIntentUrl(1, "countdown1", BASE, undefined, "short")
  assert.equal(shareUrl, `${BASE}/share/cycle/1?event=countdown1`)
  assert.equal(new URL(intent).searchParams.get("url"), shareUrl)
  assert.equal(
    decodeURIComponent(new URL(intent).searchParams.get("text") || ""),
    `${cycleShareTitle(1, "countdown1")}\n\n${cycleShareDescription(1, "countdown1")}`,
  )
  assert.ok(decodeURIComponent(new URL(shortIntent).searchParams.get("text") || "").length + 1 + 23 <= 280)
  assert.equal(cycleShareTitle(1, "countdown1"), "One Moon Remains — Cycle 1 Gi Opens Tomorrow")
  assert.match(cycleShareDescription(1, "countdown1"), /pond has gone quiet/)
  assert.match(cycleShareDescription(1, "countdown1"), /\$111\.11/)
  assert.match(cycleShareDescription(1, "countdown1"), /Dec 31, 7 PM ET \(00:00 UTC\)/)
  assert.doesNotMatch(cycleShareDescription(1, "countdown1"), /2027-01-01|T00:00:00|cracked golden 1|crescent moon|third sun rises/)
  assert.equal(cycleShareImagePath(1, "countdown1"), "/images/cycles/cycle-1-countdown-1day.jpg")
  assert.match(cycleShareImageAlt(1, "countdown1"), /cracked golden 1/)
  assert.match(cycleShareImageAlt(1, "countdown1"), /1 DAY/)
  assert.equal(cycleShareImageUrl(1, "countdown1", BASE), `${BASE}/images/cycles/cycle-1-countdown-1day.jpg`)
  assert.equal(cycleCastText(1, "countdown1"), `${cycleShareTitle(1, "countdown1")}\n\n${cycleShareDescription(1, "countdown1")}`)
  assert.match(cycleCastComposeUrl(1, "countdown1", shareUrl), /^https:\/\/farcaster\.xyz\/~\/compose\?/)
  assert.equal(
    decodeURIComponent(new URL(cycleCastComposeUrl(1, "countdown1", shareUrl)).searchParams.get("text") || ""),
    cycleCastText(1, "countdown1"),
  )
  assert.equal(new URL(cycleCastComposeUrl(1, "countdown1", shareUrl)).searchParams.get("embeds[]"), shareUrl)
  assert.match(cycleCastText(1, "countdown1"), /Dec 31, 7 PM ET/)
  assert.ok(Buffer.byteLength(cycleCastText(1, "gate"), "utf8") <= 1024)
  assert.ok(Buffer.byteLength(cycleCastText(1, "countdown1"), "utf8") <= 1024)
})

test("every cycle event shares the full title and body, with a short X line under 280", () => {
  for (const event of ["start", "countdown", "countdown1", "gate", "reminder", "end"] as const) {
    const title = cycleShareTitle(1, event)
    const body = cycleShareDescription(1, event)
    const full = `${title}\n\n${body}`
    const shareUrl = cycleShareUrl(1, event, BASE)
    assert.equal(cycleFullShareText(1, event), full)
    assert.equal(cycleCastText(1, event), full)
    assert.equal(cycleShareText(1, event, shareUrl), `${full}\n\n${shareUrl}`)
    assert.equal(decodeURIComponent(new URL(cycleXIntentUrl(1, event, BASE)).searchParams.get("text") || ""), full)
    const shortText = decodeURIComponent(new URL(cycleXIntentUrl(1, event, BASE, undefined, "short")).searchParams.get("text") || "")
    assert.ok(shortText.length + 1 + 23 <= 280, `${event} short ${shortText.length}`)
    assert.ok(Buffer.byteLength(full, "utf8") <= 1024, `${event} cast bytes`)
  }
})
