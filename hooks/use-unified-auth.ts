import { useEffect, useState, useCallback } from "react"
import { useAccount, useSignMessage } from "wagmi"
import { useFarcasterSDK } from "./use-farcaster-sdk"
import { createSIWEMessage, formatSIWEMessage } from "@/lib/siwe-utils"

export interface UnifiedAuthUser {
  id: string
  fid?: number
  wallet?: string
  platform: "farcaster" | "wallet"
  verified: boolean
  isNewUser?: boolean
}

/**
 * Unified auth hook that works across Farcaster and Base App
 * Automatically detects which platform the user is on and uses appropriate auth
 */
export function useUnifiedAuth() {
  const [user, setUser] = useState<UnifiedAuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Farcaster auth
  const { sdk: farcasterSdk, isSDKReady } = useFarcasterSDK()

  // Wallet auth (wagmi)
  const { address, isConnected } = useAccount()
  const { signMessageAsync } = useSignMessage()

  // Detect platform and initialize auth
  useEffect(() => {
    const detectAndAuth = async () => {
      setLoading(true)
      setError(null)

      try {
        // Check if Farcaster SDK is available and initialized
        if (farcasterSdk && isSDKReady) {
          try {
            // Try Farcaster auth first
            const context = await (typeof farcasterSdk.context === "function"
              ? farcasterSdk.context()
              : farcasterSdk.context?.then
              ? farcasterSdk.context
              : farcasterSdk.context)

            if (context?.user?.fid) {
              setUser({
                id: `fid-${context.user.fid}`,
                fid: context.user.fid,
                platform: "farcaster",
                verified: true,
              })
              setLoading(false)
              return
            }
          } catch (err) {
            console.log("[v0] Farcaster SDK auth not available, trying wallet")
          }
        }

        // Fall back to wallet auth
        if (isConnected && address) {
          setUser({
            id: `wallet-${address}`,
            wallet: address,
            platform: "wallet",
            verified: false, // Will be verified after SIWE
          })
          setLoading(false)
          return
        }

        // No auth available
        setUser(null)
        setLoading(false)
      } catch (err) {
        console.error("[v0] Auth detection error:", err)
        setError(err instanceof Error ? err.message : "Auth failed")
        setLoading(false)
      }
    }

    detectAndAuth()
  }, [farcasterSdk, isSDKReady, isConnected, address])

  /**
   * Sign in with SIWE (for wallet/Base App users)
   */
  const signInWithSIWE = useCallback(async (): Promise<boolean> => {
    if (!address || !signMessageAsync) {
      setError("Wallet not connected")
      return false
    }

    try {
      setLoading(true)
      setError(null)

      // Get nonce from server
      const nonceRes = await fetch("/api/auth/siwe/nonce")
      if (!nonceRes.ok) throw new Error("Failed to get nonce")
      const { nonce } = await nonceRes.json()

      // Create SIWE message
      const siweMessage = createSIWEMessage(address, 8453, nonce)
      const formattedMessage = formatSIWEMessage(siweMessage)

      // Sign the message with wallet
      const signature = await signMessageAsync({
        message: formattedMessage,
        account: address,
      })

      // Verify signature with server
      const verifyRes = await fetch("/api/auth/siwe/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: siweMessage,
          signature,
        }),
      })

      if (!verifyRes.ok) {
        const errData = await verifyRes.json()
        throw new Error(errData.error || "Verification failed")
      }

      const verified = await verifyRes.json()

      // Update user state
      setUser({
        id: verified.user.id,
        wallet: address,
        platform: "wallet",
        verified: true,
        isNewUser: verified.user.new_user,
      })

      setLoading(false)
      return true
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : "SIWE signing failed"
      setError(errorMsg)
      setLoading(false)
      return false
    }
  }, [address, signMessageAsync])

  /**
   * Sign out
   */
  const signOut = useCallback(() => {
    setUser(null)
    setError(null)
  }, [])

  return {
    user,
    loading,
    error,
    isAuthenticated: !!user?.verified,
    isFarcaster: user?.platform === "farcaster",
    isWallet: user?.platform === "wallet",
    signInWithSIWE,
    signOut,
  }
}
