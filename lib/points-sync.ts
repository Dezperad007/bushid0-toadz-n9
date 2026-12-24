const POINTS_DIRTY_KEY = "bt_points_dirty"

/** Mark points stale so the home page refreshes after Super Toby or a claim. */
export function markPointsDirty(): void {
  try {
    window.sessionStorage.setItem(POINTS_DIRTY_KEY, String(Date.now()))
  } catch {
    /* storage blocked */
  }
}

export function consumePointsDirty(): boolean {
  try {
    const value = window.sessionStorage.getItem(POINTS_DIRTY_KEY)
    if (!value) return false
    window.sessionStorage.removeItem(POINTS_DIRTY_KEY)
    return true
  } catch {
    return false
  }
}

export function peekPointsDirty(): boolean {
  try {
    return !!window.sessionStorage.getItem(POINTS_DIRTY_KEY)
  } catch {
    return false
  }
}
