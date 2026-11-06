/** Existing Bushido server wallet authentication shared by every Privy signer. */
import { clearWalletSessionToken, storeWalletSessionToken } from "@/lib/auth-fetch"
import {
  clearWalletSession,
  createSIWEMessage,
  formatSIWEMessage,
  hasWalletSession,
} from "@/lib/siwe-core"
import { getPrivyAddress, getPrivySigner } from "./provider"

let signing: { address: string; promise: Promise<void> } | null = null
const declined = new Set<string>()

export function retryPrivyWalletSession(address: string): void {
  declined.delete(address.toLowerCase())
}

export async function createPrivyWalletSession(address: string, sign: (message: string) => Promise<string>): Promise<void> {
  const normalized = address.toLowerCase()
  if (getPrivyAddress() !== normalized) throw new Error("The selected wallet changed. Please retry with your current wallet.")
  if (declined.has(normalized)) throw new Error("Open your wallet menu to retry sign-in when you're ready.")
  if (signing?.address === normalized) return signing.promise
  const promise = (async () => {
    if (await hasWalletSession(address)) return
    // A session is address-bound. Never retain a previous wallet's server cookie/header.
    await clearWalletSession()
    const nonceRes = await fetch("/api/auth/siwe/nonce", { credentials: "include" })
    if (!nonceRes.ok) throw new Error("Could not prepare wallet sign-in. Please try again.")
    const { nonce } = await nonceRes.json()
    const message = createSIWEMessage(address, 8453, nonce)
    if (getPrivyAddress() !== normalized) throw new Error("The selected wallet changed before signing. Please retry with your current wallet.")
    const signature = await sign(formatSIWEMessage(message))
    if (getPrivyAddress() !== normalized) throw new Error("Your wallet changed before signing completed. Please retry with your current wallet.")
    const verify = await fetch("/api/auth/siwe/verify", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, signature }),
    })
    if (!verify.ok) {
      const error = await verify.json().catch(() => ({}))
      throw new Error(error?.error || "Wallet sign-in failed")
    }
    const data = await verify.json()
    if (getPrivyAddress() !== normalized) {
      // Never retain a slow previous-wallet verification after a fast switch.
      await clearWalletSession()
      throw new Error("Your wallet changed before sign-in completed. Please retry with your current wallet.")
    }
    clearWalletSessionToken()
    storeWalletSessionToken(data?.sessionToken)
  })().catch((error: unknown) => {
    declined.add(normalized)
    throw error
  }).finally(() => {
    if (signing?.address === normalized) signing = null
  })
  signing = { address: normalized, promise }
  return promise
}

/** All existing claim/points/agent actions use this instead of choosing a raw provider's signer. */
export async function ensureActiveWalletSession(
  provider: import("@/lib/privy/session-dispatch").ArrayRpcProvider,
  address: string,
): Promise<void> {
  if (!getPrivyAddress() || getPrivyAddress() !== address.toLowerCase()) {
    throw new Error("Your selected Privy wallet is unavailable. Please reconnect it.")
  }
  const sign = getPrivySigner()
  if (!sign) throw new Error("Your selected Privy wallet is unavailable. Please reconnect it.")
  return createPrivyWalletSession(address, sign)
}
