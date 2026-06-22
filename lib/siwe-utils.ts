import { verifyMessage } from "viem"
import { supabaseServiceRole } from "@/lib/supabase-server"

/**
 * SIWE (Sign-In with Ethereum) utilities for wallet-based authentication
 * Supports Base App and other EVM chains
 */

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

/**
 * Verifies a SIWE signature and returns the address if valid
 */
export async function verifySIWESignature(
  message: SIWEMessage,
  signature: string,
): Promise<{ valid: boolean; address?: string; error?: string }> {
  try {
    // Check message hasn't expired
    if (message.expirationTime) {
      const expirationTime = new Date(message.expirationTime)
      if (new Date() > expirationTime) {
        return { valid: false, error: "Message has expired" }
      }
    }

    // Format and verify the signature
    const formattedMessage = formatSIWEMessage(message)
    const recoveredAddress = await verifyMessage({
      address: message.address as `0x${string}`,
      message: formattedMessage,
      signature: signature as `0x${string}`,
    })

    if (recoveredAddress.toLowerCase() === message.address.toLowerCase()) {
      return { valid: true, address: message.address }
    }

    return { valid: false, error: "Signature verification failed" }
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : "Unknown error" }
  }
}

/**
 * Stores a verified signature in the database for replay prevention
 */
export async function storeSignature(
  address: string,
  nonce: string,
  signature: string,
  chainId: number,
): Promise<boolean> {
  try {
    const { error } = await supabaseServiceRole.from("auth_signatures").insert([
      {
        wallet_address: address.toLowerCase(),
        nonce,
        signature,
        chain_id: chainId,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(), // 5 minute validity
      },
    ])

    if (error) {
      console.error("[v0] Failed to store signature:", error)
      return false
    }

    return true
  } catch (err) {
    console.error("[v0] Error storing signature:", err)
    return false
  }
}

/**
 * Checks if a nonce has already been used (replay prevention)
 */
export async function isNonceUsed(nonce: string): Promise<boolean> {
  try {
    const { data, error } = await supabaseServiceRole
      .from("auth_signatures")
      .select("id")
      .eq("nonce", nonce)
      .single()

    if (error && error.code === "PGRST116") {
      // No rows found - nonce is fresh
      return false
    }

    return !!data
  } catch (err) {
    console.error("[v0] Error checking nonce:", err)
    return false
  }
}
