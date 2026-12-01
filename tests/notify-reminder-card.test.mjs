/** Reminder card copy and wiring: lore-true, gold on navy, no banned words, 3-day snooze. */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

test("reminder card copy follows the style and lore rules", () => {
  const card = read("components/notify-reminder-card.tsx")
  assert.doesNotMatch(card, /\btracker\b|\bdice\b|\broll\b|🎲/i)
  assert.doesNotMatch(card, /#1652F0|purple|violet/i)
  assert.match(card, /#e0b23a/)
  assert.match(card, /#001F3F/)
  // 🔺 is PATIENCE; the card pairs it with patience, never with the leaf.
  assert.match(card, /🔺/)
  assert.match(card, /Patience/)
  assert.doesNotMatch(card, /🔺[^"]*leaf/i)
})

test("page wires the card through addMiniApp with a 3-day snooze", () => {
  const page = read("app/page.tsx")
  assert.match(page, /<NotifyReminderCard/)
  assert.match(page, /requestAddMiniApp\(\{ notificationsOnly: true \}\)/)
  assert.match(page, /onLater=\{snoozeReminder\}/)
  assert.match(page, /writeStorage\(localStorage, REMINDER_BANNER_KEY, String\(Date\.now\(\) \+ REMINDER_BANNER_MS\)\)/)
  // The design preview flag is development-only.
  assert.match(page, /process\.env\.NODE_ENV === "development"\) \{\s*const mode = new URLSearchParams\(window\.location\.search\)\.get\("previewNotify"\)/)
})
