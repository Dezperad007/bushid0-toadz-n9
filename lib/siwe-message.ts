// Preserve existing imports. Shared primitives are now dependency-light.
export {
  createSIWEMessage,
  formatSIWEMessage,
  generateNonce,
  legacyEnsureWalletSession,
  hasWalletSession,
  waitForWalletSession,
  clearWalletSession,
} from "./siwe-core"
export type { SIWEMessage } from "./siwe-core"

export { signSIWE } from "./siwe-signer"

/** Existing callers transparently select either Privy or this raw legacy signer. */
import { legacyEnsureWalletSession } from "./siwe-core"

export async function ensureWalletSession(
  provider: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  address: string,
): Promise<void> {
  const { ensureActiveWalletSession } = await import("@/lib/privy/session-dispatch")
  return ensureActiveWalletSession(provider, address, () => legacyEnsureWalletSession(provider, address))
}
