import assert from "node:assert/strict"
import test from "node:test"
import type { Context } from "@farcaster/miniapp-sdk"
import {
  canRequestAddMiniApp,
  canShowNotificationReminder,
  createMiniAppEvidence,
  readMiniAppContext,
  reduceMiniAppEvidence,
  resolveMiniAppState,
  supportsAddMiniApp,
  noteVisit,
  REMINDER_BANNER_MS,
} from "../lib/miniapp-add-state.ts"

function context(client: {
  added: boolean
  notificationDetails?: { token: string; url: string }
}): Context.MiniAppContext {
  return { user: { fid: 42 }, client: { clientFid: 9152, ...client } }
}

test("add state stays unknown until the context promise resolves", () => {
  assert.deepEqual(resolveMiniAppState(createMiniAppEvidence()), {
    status: "unknown",
    hasNotifications: false,
  })
})

test("an added context with notifications hides add and notification prompts", () => {
  let state = reduceMiniAppEvidence(createMiniAppEvidence(), {
    type: "context",
    context: context({ added: true, notificationDetails: { token: "redacted", url: "https://example.invalid" } }),
  })
  state = reduceMiniAppEvidence(state, { type: "serverToken" })
  assert.deepEqual(resolveMiniAppState(state), { status: "added", hasNotifications: true })
})

test("an added context without tokens is notifications-only, not another add", () => {
  let state = reduceMiniAppEvidence(createMiniAppEvidence(), {
    type: "context",
    context: context({ added: true }),
  })
  state = reduceMiniAppEvidence(state, { type: "serverToken" })
  assert.deepEqual(resolveMiniAppState(state), { status: "added", hasNotifications: false })
})

test("matching stored token recovers a stale added:false launch snapshot", () => {
  let state = reduceMiniAppEvidence(createMiniAppEvidence(), {
    type: "context",
    context: context({ added: false }),
  })
  state = reduceMiniAppEvidence(state, { type: "serverToken" })
  assert.deepEqual(resolveMiniAppState(state), { status: "added", hasNotifications: true })
})

test("local success is a fallback and removal overrides it", () => {
  let state = reduceMiniAppEvidence(createMiniAppEvidence(true), {
    type: "context",
    context: context({ added: false }),
  })
  assert.deepEqual(resolveMiniAppState(state), { status: "added", hasNotifications: false })
  state = reduceMiniAppEvidence(state, { type: "removed" })
  state = reduceMiniAppEvidence(state, { type: "serverToken" })
  assert.deepEqual(resolveMiniAppState(state), { status: "not-added", hasNotifications: false })
  assert.equal(state.localAdded, false)
})

test("lifecycle events beat an older launch context and server replies", () => {
  let state = reduceMiniAppEvidence(createMiniAppEvidence(), { type: "added", hasNotificationDetails: true })
  state = reduceMiniAppEvidence(state, { type: "context", context: context({ added: false }) })
  state = reduceMiniAppEvidence(state, { type: "serverToken" })
  assert.deepEqual(resolveMiniAppState(state), { status: "added", hasNotifications: true })
  state = reduceMiniAppEvidence(state, { type: "notificationsDisabled" })
  assert.deepEqual(resolveMiniAppState(state), { status: "added", hasNotifications: false })
})

test("notifications enabled without a prior added event suppresses prompts", () => {
  const state = reduceMiniAppEvidence(createMiniAppEvidence(), { type: "notificationsEnabled" })
  assert.deepEqual(resolveMiniAppState(state), { status: "added", hasNotifications: true })
})

test("promise and legacy contexts are both awaited", async () => {
  const expected = context({ added: true })
  assert.equal(await readMiniAppContext({ context: Promise.resolve(expected) }), expected)
  assert.equal(await readMiniAppContext({ context: async () => expected }), expected)
})

test("plain web and Base without add capability never offer a Farcaster add", () => {
  const base = { isMiniApp: true, isBaseApp: false, hasAddAction: true, capabilities: ["actions.addMiniApp"] }
  assert.equal(supportsAddMiniApp(base), true)
  assert.equal(supportsAddMiniApp({ ...base, isBaseApp: true }), true)
  assert.equal(supportsAddMiniApp({ ...base, isBaseApp: true, capabilities: ["actions.ready"] }), false)
  assert.equal(supportsAddMiniApp({ ...base, isBaseApp: true, capabilities: [] }), false)
  assert.equal(supportsAddMiniApp({ ...base, isMiniApp: false, isBaseApp: false }), false)
  assert.equal(supportsAddMiniApp({ ...base, hasAddAction: false }), false)
})

test("claim-time prompt guard blocks every already-added automatic prompt", () => {
  for (const withToken of [true, false]) {
    let state = reduceMiniAppEvidence(createMiniAppEvidence(), {
      type: "context", context: context({ added: true }),
    })
    if (withToken) state = reduceMiniAppEvidence(state, { type: "serverToken" })
    assert.equal(canRequestAddMiniApp(state,
      { automatic: true, notificationsOnly: false },
      { automaticPromptOpened: false, sessionPrompted: false, snoozed: false }, true), false)
  }
})

test("automatic prompt is blocked by session and snooze, then allowed once to a new user", () => {
  let state = reduceMiniAppEvidence(createMiniAppEvidence(), {
    type: "context", context: context({ added: false }),
  })
  const auto = { automatic: true, notificationsOnly: false }
  const session = { automaticPromptOpened: false, sessionPrompted: false, snoozed: false }
  assert.equal(canRequestAddMiniApp(state, auto, session, true), true)
  assert.equal(canRequestAddMiniApp(state, auto, { ...session, sessionPrompted: true }, true), false)
  assert.equal(canRequestAddMiniApp(state, auto, { ...session, snoozed: true }, true), false)
  state = reduceMiniAppEvidence(state, { type: "added", hasNotificationDetails: false })
  assert.equal(canRequestAddMiniApp(state, auto, session, true), false)
})

test("added users never auto-prompt; removal permits a fresh, snooze-aware add", () => {
  let state = reduceMiniAppEvidence(createMiniAppEvidence(), {
    type: "context", context: context({ added: true }),
  })
  state = reduceMiniAppEvidence(state, { type: "notificationsDisabled" })
  assert.equal(canRequestAddMiniApp(state,
    { automatic: false, notificationsOnly: true },
    { automaticPromptOpened: false, sessionPrompted: false, snoozed: false }, true), true)
  assert.equal(canRequestAddMiniApp(state,
    { automatic: true, notificationsOnly: false },
    { automaticPromptOpened: false, sessionPrompted: false, snoozed: false }, true), false)
  state = reduceMiniAppEvidence(state, { type: "removed" })
  assert.equal(canRequestAddMiniApp(state,
    { automatic: true, notificationsOnly: false },
    { automaticPromptOpened: false, sessionPrompted: false, snoozed: false }, true), true)
  assert.equal(canRequestAddMiniApp(state,
    { automatic: true, notificationsOnly: false },
    { automaticPromptOpened: false, sessionPrompted: true, snoozed: false }, true), false)
  assert.equal(canRequestAddMiniApp(state,
    { automatic: false, notificationsOnly: true },
    { automaticPromptOpened: false, sessionPrompted: false, snoozed: false }, true), false)
})

test("notification reminder is opt-in useful: only added, disabled, unthrottled users", () => {
  const base = { supported: true, initialized: true, snoozed: false }
  for (const added of [true, false]) {
    let state = reduceMiniAppEvidence(createMiniAppEvidence(), {
      type: "context", context: context({ added }),
    })
    assert.equal(canShowNotificationReminder(state, base), added)
    if (added) {
      state = reduceMiniAppEvidence(state, { type: "notificationsEnabled" })
      assert.equal(canShowNotificationReminder(state, base), false)
    }
  }
  const disabled = reduceMiniAppEvidence(createMiniAppEvidence(), {
    type: "context", context: context({ added: true }),
  })
  assert.equal(canShowNotificationReminder(disabled, { ...base, snoozed: true }), false)
  assert.equal(canShowNotificationReminder(disabled, { ...base, supported: false }), false)
})

test("reminder card: returning not-added users too, never on top of the automatic prompt", () => {
  const notAdded = reduceMiniAppEvidence(createMiniAppEvidence(), {
    type: "context", context: context({ added: false }),
  })
  const base = { supported: true, initialized: true, snoozed: false }
  assert.equal(canShowNotificationReminder(notAdded, base), false)
  assert.equal(canShowNotificationReminder(notAdded, { ...base, returning: true }), true)
  assert.equal(canShowNotificationReminder(notAdded, { ...base, returning: true, autoPromptedThisSession: true }), false)
  assert.equal(canShowNotificationReminder(notAdded, { ...base, returning: true, snoozed: true }), false)
  const withNotifs = reduceMiniAppEvidence(createMiniAppEvidence(), {
    type: "context", context: context({ added: true, notificationDetails: { token: "t", url: "u" } }),
  })
  assert.equal(canShowNotificationReminder(withNotifs, { ...base, returning: true }), false)
  assert.equal(canShowNotificationReminder(createMiniAppEvidence(), { ...base, returning: true }), false)
})

test("noteVisit: first visit is not returning; a visit 12h+ later is", () => {
  const map = new Map<string, string>()
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) } as unknown as Storage
  assert.equal(noteVisit(storage, 1_000), false)
  assert.equal(noteVisit(storage, 1_000 + 60_000), false)
  assert.equal(noteVisit(storage, 1_000 + 12 * 60 * 60 * 1000), true)
  const broken = { getItem: () => { throw new Error("blocked") }, setItem: () => { throw new Error("blocked") } } as unknown as Storage
  assert.equal(noteVisit(broken, 5), false)
})

test("reminder throttle is 3 days", () => {
  assert.equal(REMINDER_BANNER_MS, 3 * 24 * 60 * 60 * 1000)
})
