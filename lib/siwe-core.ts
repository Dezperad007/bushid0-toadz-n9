// Existing BOM-safe SIWE implementation; no imports from the Privy dispatcher.
import {
  clearWalletSessionToken as legacyClearWalletSessionToken,
  forgetWalletSessionToken,
  restoreWalletSessionToken,
  storeWalletSessionToken,
  hasCachedWalletSession,
  walletFetch,
} from "@/lib/auth-fetch"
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

function isUserRejection(err: unknown): boolean {
  const e = err as { code?: number; message?: string } | undefined
  if (e?.code === 4001) return true
  return /reject|denied|cancell?ed|user refused|user closed/i.test(e?.message ?? "")
}

function normalizeSignature(value: unknown): string {
  if (typeof value !== "string" || !value) throw new Error("Wallet sign-in failed")
  return value.startsWith("0x") ? value : `0x${value}`
}

/**
 * personal_sign with the standard [message, address] order. A few mobile
 * wallets, including some Coinbase Wallet builds, reject that order and only
 * accept [address, message]. Retry that order only when the wallet itself
 * refused the request shape, never after the user cancels.
 */
export async function personalSignMessage(
  provider: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  message: string,
  address: string,
): Promise<string> {
  const { toHex } = await import("viem")
  const hex = toHex(message)
  try {
    return normalizeSignature(await provider.request({ method: "personal_sign", params: [hex, address] }))
  } catch (err) {
    if (isUserRejection(err)) throw err
    const detail = err instanceof Error ? err.message : String(err ?? "")
    if (!/invalid|parameter|argument|expected|order/i.test(detail)) throw err
    return normalizeSignature(await provider.request({ method: "personal_sign", params: [address, hex] }))
  }
}

export function generateNonce(): string {
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15)
}

export async function legacyEnsureWalletSession(
  provider: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  address: string,
): Promise<void> {

  // Same wallet with a still-valid session (active, or cached from before a
  // switch/disconnect): reuse it, no signature.
  if (await hasWalletSession(address)) return
  // Whatever token is active belongs to another wallet or is no longer valid.
  legacyClearWalletSessionToken()
  const { getAddress } = await import("viem")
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
  const signature = await personalSignMessage(provider, formatSIWEMessage(message), signer)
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

type SessionCheck = { status: "match" | "mismatch" | "error" }

async function readActiveSession(address: string): Promise<SessionCheck> {
  try {
    const res = await walletFetch("/api/auth/siwe/session")
    if (!res.ok) return { status: "error" }
    const s = await res.json()
    if (s?.authenticated && String(s.wallet).toLowerCase() === address.toLowerCase()) return { status: "match" }
    return { status: "mismatch" }
  } catch {
    return { status: "error" }
  }
}

/**
 * True when the server accepts a session for exactly this wallet. If the active
 * session is for another wallet (or none), this wallet's own cached token is
 * restored and re-checked, so returning to a wallet never needs a new signature
 * while its 7-day session is still valid. A different wallet never matches.
 *
 * A transient session-endpoint failure must not wipe a still-valid cached token:
 * that used to make /game ask for a second signature after signing in on /.
 */
export async function hasWalletSession(address: string): Promise<boolean> {
  const first = await readActiveSession(address)
  if (first.status === "match") return true
  if (first.status === "error") {
    await new Promise((resolve) => setTimeout(resolve, 160))
    const retry = await readActiveSession(address)
    if (retry.status === "match") return true
    if (retry.status === "error") return hasCachedWalletSession(address)
  }
  if (!restoreWalletSessionToken(address)) return hasCachedWalletSession(address) && first.status === "error"
  const second = await readActiveSession(address)
  if (second.status === "match") return true
  if (second.status === "error") return true
  forgetWalletSessionToken(address)
  legacyClearWalletSessionToken()
  return false
}

/** Re-check a few times so a page that just hydrated can reuse the home-page session. */
export async function waitForWalletSession(address: string, attempts = 5): Promise<boolean> {
  for (let i = 0; i < attempts; i++) {
    if (await hasWalletSession(address)) return true
    if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 120 * (i + 1)))
  }
  return false
}

export async function clearWalletSession(): Promise<void> {
  legacyClearWalletSessionToken()
  await fetch("/api/auth/siwe/session", { method: "DELETE", credentials: "include" }).catch(() => {})
}
