import type { Context } from "@farcaster/miniapp-sdk"
type MiniAppContext = Context.MiniAppContext

export const APP_ADDED_KEY = "toad_app_added"
export const ADD_SESSION_KEY = "toad_add_prompted"
export const ADD_SNOOZE_KEY = "toad_add_snooze_until"
export const ADD_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000
export const REMINDER_BANNER_KEY = "toad_reminder_banner_until"
/** The notifications reminder card shows at most once every 3 days ("Later" snoozes 3 days too). */
export const REMINDER_BANNER_MS = 3 * 24 * 60 * 60 * 1000
/** First visit timestamp; a visit after this one is a returning visit. */
export const FIRST_SEEN_KEY = "toad_first_seen_at"
/** A returning visit must come at least this long after the first one. */
export const RETURNING_AFTER_MS = 12 * 60 * 60 * 1000

export type MiniAppAdditionState = "unknown" | "not-added" | "added"

export interface MiniAppEvidence {
  initialized: boolean
  lifecycleRevision: number
  contextAdded: boolean | null
  localAdded: boolean
  serverHasToken: boolean
  notifications: boolean | null
  removed: boolean
}

export type MiniAppEvidenceAction =
  | { type: "initialize"; localAdded: boolean }
  | { type: "context"; context: MiniAppContext }
  | { type: "serverToken" }
  | { type: "added"; hasNotificationDetails: boolean }
  | { type: "removed" }
  | { type: "notificationsEnabled" }
  | { type: "notificationsDisabled" }

export function createMiniAppEvidence(localAdded = false): MiniAppEvidence {
  return {
    initialized: false,
    lifecycleRevision: 0,
    contextAdded: null,
    localAdded,
    serverHasToken: false,
    notifications: null,
    removed: false,
  }
}

/** A live lifecycle event is newer than the promise-valued launch context. */
export function reduceMiniAppEvidence(
  state: MiniAppEvidence,
  action: MiniAppEvidenceAction,
): MiniAppEvidence {
  switch (action.type) {
    case "initialize":
      return createMiniAppEvidence(action.localAdded)
    case "context": {
      // Don't overwrite an add/remove event that arrived while context resolved.
      if (state.lifecycleRevision !== 0) return state
      const client = action.context?.client
      if (!client) return state
      return {
        ...state,
        initialized: true,
        contextAdded: typeof client.added === "boolean" ? client.added : null,
        // Missing notification details can mean disabled, OR a stale launch
        // snapshot. The server check below can distinguish the latter.
        notifications: client.notificationDetails ? true : null,
        removed: false,
      }
    }
    case "serverToken":
      // An added client with no current details explicitly has notifications off.
      // Otherwise a same-user, same-host enabled token proves an add (sometimes
      // the client launch snapshot still says added:false after an add event).
      if (!state.initialized || state.removed || state.lifecycleRevision !== 0 || state.contextAdded === true) return state
      return { ...state, serverHasToken: true }
    case "added":
      return {
        ...state,
        initialized: true,
        lifecycleRevision: state.lifecycleRevision + 1,
        contextAdded: true,
        localAdded: true,
        serverHasToken: false,
        notifications: action.hasNotificationDetails,
        removed: false,
      }
    case "removed":
      return {
        ...createMiniAppEvidence(false),
        initialized: true,
        lifecycleRevision: state.lifecycleRevision + 1,
        contextAdded: false,
        notifications: false,
        removed: true,
      }
    case "notificationsEnabled":
      return {
        ...state,
        initialized: true,
        lifecycleRevision: state.lifecycleRevision + 1,
        contextAdded: true,
        localAdded: true,
        serverHasToken: false,
        notifications: true,
        removed: false,
      }
    case "notificationsDisabled":
      // Enabling notifications is positive proof of an add; disabling them is
      // meaningful only for an added user. A malformed not-added host cannot
      // use a disabled event to suppress the otherwise valid add action.
      if (resolveMiniAppState(state).status !== "added") return state
      return {
        ...state,
        initialized: true,
        lifecycleRevision: state.lifecycleRevision + 1,
        notifications: false,
      }
  }
}

export function resolveMiniAppState(evidence: MiniAppEvidence): {
  status: MiniAppAdditionState
  hasNotifications: boolean
} {
  if (!evidence.initialized) return { status: "unknown", hasNotifications: false }
  const added = !evidence.removed &&
    (evidence.contextAdded === true || evidence.localAdded || evidence.serverHasToken)
  return {
    status: added ? "added" : "not-added",
    hasNotifications: added && !evidence.removed &&
      (evidence.notifications === true || (evidence.contextAdded !== true && evidence.serverHasToken)),
  }
}


export type AddPromptOptions = { automatic: boolean; notificationsOnly: boolean }
export type AddPromptSession = { automaticPromptOpened: boolean; sessionPrompted: boolean; snoozed: boolean }
export type NotificationReminderState = {
  supported: boolean
  initialized: boolean
  snoozed: boolean
  /** Returning visitor (seen before, at least RETURNING_AFTER_MS ago). Required to remind not-added users. */
  returning?: boolean
  /** The automatic add prompt already opened this session: never stack a second ask on top. */
  autoPromptedThisSession?: boolean
}

/**
 * The gold "turn on daily notifications" card:
 *  - added users with notifications off, or
 *  - returning users who have not added the app (and did not just see the automatic add prompt),
 * throttled to once every REMINDER_BANNER_MS by the caller via `snoozed`.
 */
export function canShowNotificationReminder(
  evidence: MiniAppEvidence,
  { supported, initialized, snoozed, returning = false, autoPromptedThisSession = false }: NotificationReminderState,
) {
  const state = resolveMiniAppState(evidence)
  if (!supported || !initialized || snoozed) return false
  if (state.status === "added") return !state.hasNotifications
  if (state.status === "not-added") return returning && !autoPromptedThisSession
  return false
}

/**
 * Records the first visit and reports whether this is a returning one. Call once per page load.
 * Storage failures (locked-down webviews) count as not returning, so nobody gets nagged by mistake.
 */
export function noteVisit(storage: Storage, now: number = Date.now()): boolean {
  const first = Number(readStorage(storage, FIRST_SEEN_KEY))
  if (!Number.isFinite(first) || first <= 0) {
    writeStorage(storage, FIRST_SEEN_KEY, String(now))
    return false
  }
  return now - first >= RETURNING_AFTER_MS
}


export function canRequestAddMiniApp(
  evidence: MiniAppEvidence,
  { automatic, notificationsOnly }: AddPromptOptions,
  session: AddPromptSession,
  actionSupported: boolean,
): boolean {
  const state = resolveMiniAppState(evidence)
  if (!actionSupported || state.status === "unknown") return false
  if (automatic) {
    return state.status === "not-added" &&
      !session.automaticPromptOpened && !session.sessionPrompted && !session.snoozed
  }
  if (notificationsOnly) return state.status === "added" && !state.hasNotifications
  if (state.status === "added" && state.hasNotifications) return false
  // An added client with no token still has an explicit notifications-only state.
  // Never make an automatic open prompt masquerade as that manual menu action.
  // Local success only suppresses automatic re-asking. It is insufficient to
  // claim that the current host has notifications enabled.
  return !(state.status === "not-added" && state.hasNotifications) &&
    !(state.status === "added" && evidence.contextAdded === null)
}

export function readStorage(storage: Storage, key: string): string | null {
  try { return storage.getItem(key) } catch { return null }
}

export function writeStorage(storage: Storage, key: string, value: string) {
  try { storage.setItem(key, value) } catch { /* Webviews may block storage. */ }
}

export function removeStorage(storage: Storage, key: string) {
  try { storage.removeItem(key) } catch { /* Webviews may block storage. */ }
}

export function isSnoozed(until: string | null): boolean {
  const timestamp = Number(until)
  return Number.isFinite(timestamp) && timestamp > Date.now()
}

export async function readMiniAppContext(sdk: any): Promise<MiniAppContext> {
  // sdk.context is a promise in 0.1.x. Support the legacy frame-sdk method too.
  const context = sdk?.context
  return Promise.resolve(typeof context === "function" ? context.call(sdk) : context)
}

/** Never infer add support from a user agent or a mock standalone SDK. */
export function supportsAddMiniApp({
  isMiniApp,
  isBaseApp,
  hasAddAction,
  capabilities,
}: {
  isMiniApp: boolean
  isBaseApp: boolean
  hasAddAction: boolean
  capabilities: string[]
}) {
  if (!isMiniApp || !hasAddAction) return false
  // Base/Coinbase may expose the SDK method but not its Farcaster add action.
  // An unavailable capability list must not turn that into permission to prompt.
  if (isBaseApp) return capabilities.includes("actions.addMiniApp") || capabilities.includes("actions.addFrame")
  // Older Farcaster hosts can return a partial capability list even though the
  // real add action is supported, so presence of the action is sufficient here.
  return true
}
