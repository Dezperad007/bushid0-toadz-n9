import { createContext } from "react"

export type PrivyRoutingMode = "pending" | "legacy" | "privy"

export const PrivyRoutingModeContext = createContext<PrivyRoutingMode>("legacy")

export function resolvePrivyRoutingMode(configured: boolean, hostResolved: boolean, isMiniApp: boolean): PrivyRoutingMode {
  if (!configured) return "legacy"
  if (!hostResolved) return "pending"
  return isMiniApp ? "legacy" : "privy"
}

/** The mini-app SDK retains its own loading semantics. Only new browser wallet
 * activity is suspended while the configured provider tree is selected. */
export function isWalletRoutingPending(mode: PrivyRoutingMode): boolean {
  return mode === "pending"
}
