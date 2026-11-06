let initialized = false
let active = false

export function markPrivyBridgeActive(next: boolean): void {
  active = next
  initialized = true
}
export function hasActivePrivyBridge(): boolean { return active }
export function wasPrivyBridgeInitialized(): boolean { return initialized }

/** Used by unit tests to restore the pristine legacy-only initialization state. */
export function resetPrivyBridgeStateForTests(): void { active = false; initialized = false }
