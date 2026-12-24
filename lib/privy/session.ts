/** Existing Bushido server wallet authentication shared by every Privy signer. */
import { storeWalletSessionToken } from "@/lib/auth-fetch"
import {
  clearWalletSession,
  createSIWEMessage,
  formatSIWEMessage,
  hasWalletSession,
} from "@/lib/siwe-core"
import { getPrivyAddress, getPrivySigner, hasPrivyProviderGeneration } from "./provider"

let signing: { address: string; generation: number; promise: Promise<void> } | null = null
let currentGeneration = 0
const declined = new Set<string>()

/** Invalidate stale cookie writes before selecting or disconnecting a wallet. */
export function beginPrivyWalletTransition(): number {
  currentGeneration += 1
  return currentGeneration
}

export function retryPrivyWalletSession(address: string): void {
  declined.delete(address.toLowerCase())
}

export async function createPrivyWalletSession(
  address: string,
  sign: (message: string) => Promise<string>,
  generation: number,
): Promise<void> {
  const normalized = address.toLowerCase()
  if (getPrivyAddress() !== normalized) throw new Error("The selected wallet is unavailable. Please reconnect it.")
  if (declined.has(normalized)) throw new Error("Open your wallet menu to retry sign-in when you're ready.")
  if (signing?.address === normalized && signing.generation === generation) return signing.promise
  const providerGeneration = hasPrivyProviderGeneration(normalized)
  if (!providerGeneration) throw new Error("The selected wallet is unavailable. Please reconnect it.")
  const current = () => generation === currentGeneration && getPrivyAddress() === normalized && hasPrivyProviderGeneration(normalized) === providerGeneration
  signing = null // transitions are serialized by the bridge; no superseded dedupe
  const promise = (async () => {
    if (!current()) throw new Error("The selected wallet changed. Please retry with your current wallet.")
    if (await hasWalletSession(address) && current()) return
    // Full reloads (home -> /game) remount Privy. Retry once before treating a
    // transient miss as "no session" and asking the wallet to sign again.
    await new Promise((resolve) => setTimeout(resolve, 180))
    if (await hasWalletSession(address) && current()) return
    // A session is address-bound. Removing the current cookie is only page-
    // local: this does not touch wallet funds or any on-chain action.
    await clearWalletSession()
    if (!current()) throw new Error("The selected wallet changed. Please retry with your current wallet.")
    const nonceRes = await fetch("/api/auth/siwe/nonce", { credentials: "include" })
    if (!nonceRes.ok) throw new Error("Could not prepare wallet sign-in. Please try again.")
    const { nonce } = await nonceRes.json()
    if (typeof nonce !== "string" || !nonce) throw new Error("Could not prepare wallet sign-in. Please try again.")
    const message = createSIWEMessage(address, 8453, nonce)
    if (!current()) {
      throw new Error("The selected wallet changed before signing. Please retry with your current wallet.")
    }
    const signature = await sign(formatSIWEMessage(message))
    if (!current()) {
      throw new Error("Your wallet changed before signing completed. Please retry with your current wallet.")
    }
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
    if (!current()) {
      throw new Error("Your wallet changed before sign-in completed. Please retry with your current wallet.")
    }
    // A newer header token must take precedence if the wallet's old cookie
    // cannot be overwritten by a webview. The token remains server-signed and
    // address-bound, and no secret or private key is involved.
    storeWalletSessionToken(data?.sessionToken)
  })().catch((error: unknown) => {
    // Do not block an in-flight legitimate retry with a stale rejection. A
    // later explicit selection invokes retryPrivyWalletSession first.
    if (hasPrivyProviderGeneration(normalized) !== providerGeneration) declined.delete(normalized)
    else if (current()) declined.add(normalized)
    throw error
  }).finally(() => {
    if (signing?.address === normalized && signing.generation === generation) signing = null
  })
  signing = { address: normalized, generation, promise }
  return promise
}

/** Claims/points/agent actions never choose a raw window provider on Privy. */
export async function ensureActiveWalletSession(
  _selectedProvider: import("@/lib/privy/session-dispatch").ArrayRpcProvider,
  address: string,
): Promise<void> {
  const normalized = address.toLowerCase()
  if (getPrivyAddress() !== normalized) throw new Error("Your selected Privy wallet is unavailable. Please reconnect it.")
  const sign = getPrivySigner()
  if (!sign) throw new Error("Your selected Privy wallet is unavailable. Please reconnect it.")
  return createPrivyWalletSession(normalized, sign, currentGeneration)
}
