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
    domain: new URL(process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000").hostname,
    address,
    statement: "Sign in to Bushido Toad Tracker and claim elemental tokens.",
    uri: process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000",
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
  const nonceRes = await fetch("/api/auth/siwe/nonce")
  const { nonce } = await nonceRes.json()
  const siweMessage = createSIWEMessage(address, chainId, nonce)
  const siweSignature = (await provider.request({
    method: "personal_sign",
    params: [formatSIWEMessage(siweMessage), address],
  })) as string
  return { siweMessage, siweSignature }
}
