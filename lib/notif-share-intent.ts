/**
 * "Open the riddle share modal" intent from a notification tap
 * (/?notif=daily&share=1&m=<index>&d=<utc day>), used by Farcaster, Base and Web Push taps.
 *
 * In a normal browser the page tree mounts twice (legacy tree first, then the Privy
 * tree), so reading the URL once and cleaning it lost the intent on the second mount.
 * The intent is kept in module memory (survives a React remount) plus sessionStorage
 * (survives a same-tab reload) until the modal is closed, or for INTENT_TTL_MS.
 */

export type NotifShareIntent = { seed: number | null; at: number }

const KEY = "bt:notif-share-intent"
export const INTENT_TTL_MS = 2 * 60_000

let pending: NotifShareIntent | null = null

function storage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage
  } catch {
    return null
  }
}

/** Parse a location.search string; null when it isn't a daily share tap. */
export function parseNotifShareIntent(search: string, now = Date.now()): NotifShareIntent | null {
  const params = new URLSearchParams(search)
  if (params.get("notif") !== "daily" || params.get("share") !== "1") return null
  const dayParam = params.get("d")
  const day = Number(dayParam)
  return { seed: dayParam && Number.isInteger(day) ? day : null, at: now }
}

/** Remember a tap found in the URL. Returns true when the URL carried one (so it can be cleaned). */
export function captureNotifShareIntent(search: string, now = Date.now()): boolean {
  const intent = parseNotifShareIntent(search, now)
  if (!intent) return false
  pending = intent
  try {
    storage()?.setItem(KEY, JSON.stringify(intent))
  } catch {}
  return true
}

/** The live intent, if any (does not consume it; a remount must still see it). */
export function peekNotifShareIntent(now = Date.now()): NotifShareIntent | null {
  let intent = pending
  if (!intent) {
    try {
      const raw = storage()?.getItem(KEY)
      if (raw) intent = JSON.parse(raw)
    } catch {}
  }
  if (!intent || typeof intent.at !== "number" || now - intent.at > INTENT_TTL_MS) {
    if (intent) clearNotifShareIntent()
    return null
  }
  pending = intent
  return intent
}

/** Consume: the user closed the modal (or it is stale). */
export function clearNotifShareIntent(): void {
  pending = null
  try {
    storage()?.removeItem(KEY)
  } catch {}
}
