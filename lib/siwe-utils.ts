import { createPublicClient, http } from "viem"
import { base } from "viem/chains"
import { supabaseServiceRole } from "@/lib/supabase-server"

/**
 * SIWE (Sign-In with Ethereum) utilities for wallet-based authentication
 * Supports Base App and other EVM chains
 */

export { createSIWEMessage, formatSIWEMessage, generateNonce, type SIWEMessage } from "@/lib/siwe-message"
import { formatSIWEMessage, type SIWEMessage } from "@/lib/siwe-message"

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

    // Domain binding: the message must have been created for THIS app.
    const expectedDomain = new URL(process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000").hostname
    if (!message.domain || message.domain.toLowerCase() !== expectedDomain.toLowerCase()) {
      return { valid: false, error: "SIWE domain mismatch" }
    }

    // Freshness: reject messages issued more than 10 minutes ago (or in the future).
    const issuedAt = new Date(message.issuedAt).getTime()
    if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > 10 * 60 * 1000 || issuedAt - Date.now() > 60 * 1000) {
      return { valid: false, error: "SIWE message is stale" }
    }

    // Format and verify the signature (returns a boolean)
    const formattedMessage = formatSIWEMessage(message)
    // publicClient.verifyMessage supports EOAs plus smart wallets (EIP-1271,
    // and EIP-6492 for not-yet-deployed counterfactual accounts).
    const client = createPublicClient({
      chain: base,
      transport: http(process.env.BASE_RPC_URL || process.env.COINBASE_RPC_URL || "https://mainnet.base.org"),
    })
    const ok = await client.verifyMessage({
      address: message.address as `0x${string}`,
      message: formattedMessage,
      signature: signature as `0x${string}`,
    })

    if (ok) {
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

/**
 * Atomically consumes a SIWE nonce by inserting it. With the unique index on
 * auth_signatures(nonce) (see supabase/migrations/20261028_claim_points_and_share_guard.sql)
 * two concurrent requests with the same nonce cannot both succeed.
 */
export async function consumeSignatureNonce(
  address: string,
  nonce: string,
  signature: string,
  chainId: number,
): Promise<"ok" | "replay" | "error"> {
  if (!nonce || nonce.length < 8) return "replay"
  const { error } = await supabaseServiceRole.from("auth_signatures").insert([
    {
      wallet_address: address.toLowerCase(),
      nonce,
      signature,
      chain_id: chainId,
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    },
  ])
  if (!error) return "ok"
  if (error.code === "23505") return "replay"
  console.error("[siwe] Failed to consume nonce:", error)
  return "error"
}
