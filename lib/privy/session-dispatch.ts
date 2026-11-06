import { hasActivePrivyBridge, wasPrivyBridgeInitialized } from "./bridge-status"
// Session implementation is loaded only when a selected provider is ready.

export type ArrayRpcProvider = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> }

export async function ensureActiveWalletSession(
  provider: ArrayRpcProvider,
  address: string,
  legacy: () => Promise<void>,
): Promise<void> {
  if (!hasActivePrivyBridge()) {
    if (!wasPrivyBridgeInitialized()) return legacy()
    throw new Error("Your selected Privy wallet is unavailable. Please reconnect it.")
  }
  const { ensureActiveWalletSession: ensurePrivySession } = await import("./session")
  return ensurePrivySession(provider, address)
}
