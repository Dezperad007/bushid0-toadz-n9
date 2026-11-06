// Existing BOM-safe SIWE implementation; no imports from the Privy dispatcher.
import { clearWalletSessionToken as legacyClearWalletSessionToken, storeWalletSessionToken, walletFetch } from "@/lib/auth-fetch"
import { clientAuthOrigin } from "@/lib/app-domains"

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

export function createSIWEMessage(address: string, chainId = 8453, nonce?: string): SIWEMessage {
  const now = new Date()
  return {
    domain: new URL(clientAuthOrigin()).hostname,
    address,
    statement: "Sign in to Bushido Toadz and claim elemental tokens.",
    uri: clientAuthOrigin(),
    version: "1",
    chainId,
    nonce: nonce || generateNonce(),
    issuedAt: now.toISOString(),
    expirationTime: new Date(now.getTime() + 5 * 60 * 1000).toISOString(),
  }
}

export function formatSIWEMessage(message: SIWEMessage): string {
  const lines = [
    `${message.domain} wants you to sign in with your Ethereum account:`,
    message.address, "", message.statement, "", `URI: ${message.uri}`,
    `Version: ${message.version}`, `Chain ID: ${message.chainId}`, `Nonce: ${message.nonce}`,
    `Issued At: ${message.issuedAt}`,
  ]
  if (message.expirationTime) lines.push(`Expiration Time: ${message.expirationTime}`)
  return lines.join("\n")
}

export function generateNonce(): string {
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15)
}

export async function legacyEnsureWalletSession(
  provider: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  address: string,
): Promise<void> {

  try {
    const res = await walletFetch("/api/auth/siwe/session")
    const existing = await res.json()
    if (existing?.authenticated && String(existing.wallet).toLowerCase() === address.toLowerCase()) return
    if (existing?.authenticated) legacyClearWalletSessionToken()
  } catch { /* fall through to sign-in */ }
  const { getAddress, toHex } = await import("viem")
  let signer = address
  try {
    const accounts = await provider.request({ method: "eth_accounts" }) as string[] | undefined
    const match = accounts?.find((a) => a.toLowerCase() === address.toLowerCase())
    if (accounts?.length && !match) throw new Error("Your wallet is connected to a different account. Switch to " + address.slice(0, 6) + "… and try again.")
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Your wallet")) throw e
  }
  try { signer = getAddress(address) } catch { /* preserve legacy address behavior */ }
  const nonceRes = await fetch("/api/auth/siwe/nonce", { credentials: "include" })
  const { nonce } = await nonceRes.json()
  const message = createSIWEMessage(signer, 8453, nonce)
  // Hex is necessary for Coinbase Wallet in-app and some mobile providers.
  const signature = await provider.request({ method: "personal_sign", params: [toHex(formatSIWEMessage(message)), signer] }) as string
  const verify = await fetch("/api/auth/siwe/verify", {
    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, signature }),
  })
  if (!verify.ok) {
    const err = await verify.json().catch(() => ({}))
    throw new Error(err?.error || "Wallet sign-in failed")
  }
  const data = await verify.json().catch(() => ({}))
  storeWalletSessionToken(data?.sessionToken)
}

export async function hasWalletSession(address: string): Promise<boolean> {
  try {
    const res = await walletFetch("/api/auth/siwe/session")
    const s = await res.json()
    return !!s?.authenticated && String(s.wallet).toLowerCase() === address.toLowerCase()
  } catch { return false }
}

export async function clearWalletSession(): Promise<void> {
  legacyClearWalletSessionToken()
  await fetch("/api/auth/siwe/session", { method: "DELETE", credentials: "include" }).catch(() => {})
}
