import { clientAuthOrigin } from "@/lib/app-domains"
import { clearWalletSessionToken, storeWalletSessionToken, walletFetch } from "@/lib/auth-fetch"
// Client-safe SIWE helpers (no server imports). Server verification lives in lib/siwe-utils.ts.

export interface SIWEMessage {
  domain: string
  address: string
  statement: string
  uri: string
  version: string
  chainId: number
  nonce: string
  issuedAt: string
  expirationTime?: string
}

/**
 * Creates a SIWE message for the user to sign
 */
export function createSIWEMessage(
  address: string,
  chainId: number = 8453, // Base Chain ID
  nonce?: string,
): SIWEMessage {
  const now = new Date()
  const expiresIn5Minutes = new Date(now.getTime() + 5 * 60 * 1000)

  return {
    domain: new URL(clientAuthOrigin()).hostname,
    address,
    statement: "Sign in to Bushido Toadz and claim elemental tokens.",
    uri: clientAuthOrigin(),
    version: "1",
    chainId,
    nonce: nonce || generateNonce(),
    issuedAt: now.toISOString(),
    expirationTime: expiresIn5Minutes.toISOString(),
  }
}

/**
 * Formats SIWE message for signing
 */
export function formatSIWEMessage(message: SIWEMessage): string {
  const lines = [
    `${message.domain} wants you to sign in with your Ethereum account:`,
    message.address,
    "",
    message.statement,
    "",
    `URI: ${message.uri}`,
    `Version: ${message.version}`,
    `Chain ID: ${message.chainId}`,
    `Nonce: ${message.nonce}`,
    `Issued At: ${message.issuedAt}`,
  ]

  if (message.expirationTime) {
    lines.push(`Expiration Time: ${message.expirationTime}`)
  }

  return lines.join("\n")
}

/**
 * Generates a random nonce for SIWE replay prevention
 */
export function generateNonce(): string {
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15)
}


/** Signs a fresh SIWE message with an EIP-1193 provider (personal_sign). */
export async function signSIWE(
  provider: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  address: string,
  chainId: number = 8453,
): Promise<{ siweMessage: SIWEMessage; siweSignature: string }> {
  const { getAddress, toHex } = await import("viem")
  // Sign as the account the wallet actually exposes (Coinbase Wallet rejects or
  // mis-routes personal_sign for an address it does not control).
  let signer = address
  try {
    const accounts = (await provider.request({ method: "eth_accounts" })) as string[] | undefined
    const match = accounts?.find((a) => a.toLowerCase() === address.toLowerCase())
    if (accounts?.length && !match) {
      throw new Error("Your wallet is connected to a different account. Switch to " + address.slice(0, 6) + "… and try again.")
    }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Your wallet")) throw e
  }
  try {
    signer = getAddress(address)
  } catch {
    /* keep as given */
  }
  const nonceRes = await fetch("/api/auth/siwe/nonce", { credentials: "include" })
  const { nonce } = await nonceRes.json()
  const siweMessage = createSIWEMessage(signer, chainId, nonce)
  // Hex-encode: Coinbase Wallet's in-app browser and some mobile wallets mis-handle raw
  // UTF-8 strings containing newlines in personal_sign; hex is the spec form.
  const siweSignature = (await provider.request({
    method: "personal_sign",
    params: [toHex(formatSIWEMessage(siweMessage)), signer],
  })) as string
  return { siweMessage, siweSignature }
}

/**
 * Makes sure the browser holds a valid httpOnly wallet session for `address`
 * (GET /api/auth/siwe/session); if not, asks the wallet to sign a SIWE message
 * and exchanges it at /api/auth/siwe/verify, which sets the cookie.
 * Throws if the user rejects the signature -- callers must do this BEFORE
 * asking the user to pay anything.
 */
export async function ensureWalletSession(
  provider: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  address: string,
): Promise<void> {
  try {
    const res = await walletFetch("/api/auth/siwe/session")
    const s = await res.json()
    if (s?.authenticated && String(s.wallet).toLowerCase() === address.toLowerCase()) return
    if (s?.authenticated) clearWalletSessionToken() // session for a different wallet
  } catch {
    /* fall through to sign-in */
  }
  const { siweMessage, siweSignature } = await signSIWE(provider, address)
  const verify = await fetch("/api/auth/siwe/verify", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: siweMessage, signature: siweSignature }),
  })
  if (!verify.ok) {
    const err = await verify.json().catch(() => ({}))
    throw new Error(err?.error || "Wallet sign-in failed")
  }
  const data = await verify.json().catch(() => ({}))
  storeWalletSessionToken(data?.sessionToken)
}

/** True if a valid wallet session for `address` already exists. Never prompts the wallet. */
export async function hasWalletSession(address: string): Promise<boolean> {
  try {
    const res = await walletFetch("/api/auth/siwe/session")
    const s = await res.json()
    return !!s?.authenticated && String(s.wallet).toLowerCase() === address.toLowerCase()
  } catch {
    return false
  }
}

/** Sign out of the wallet session (cookie + header token). */
export async function clearWalletSession(): Promise<void> {
  clearWalletSessionToken()
  await fetch("/api/auth/siwe/session", { method: "DELETE", credentials: "include" }).catch(() => {})
}
