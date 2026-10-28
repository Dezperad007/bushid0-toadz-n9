"use client"

import { useState, useEffect, useCallback } from "react"
import { authFetch } from "@/lib/auth-fetch"
// @ts-ignore - try miniapp-sdk first, fall back to frame-sdk
type SDK = any

interface User {
  fid: number
  username?: string
  displayName?: string
  pfpUrl?: string
  custodyAddress?: string
  verifications?: string[]
}

interface AuthState {
  user: User | null
  isAuthenticated: boolean
  isLoading: boolean
  error: string | null
}

export function useQuickAuth(sdk: SDK | null) {
  const [authState, setAuthState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    isLoading: true,
    error: null,
  })

  // Initialize user from SDK context
  useEffect(() => {
    const initializeAuth = async () => {
      if (!sdk) {
        setAuthState({
          user: null,
          isAuthenticated: false,
          isLoading: false,
          error: "SDK not available",
        })
        return
      }

      try {
        console.log("🔐 Starting authentication process...")

        // Get context from SDK
        const context = await sdk.context
        console.log("🔐 SDK context:", context)

        if (context?.user) {
          const user: User = {
            fid: context.user.fid,
            username: context.user.username,
            displayName: context.user.displayName,
            pfpUrl: context.user.pfpUrl,
            custodyAddress: context.user.custodyAddress,
            verifications: context.user.verifications,
          }

          console.log("🔐 User authenticated:", user)

          // Initialize user in points system
          await initializeUserInPointsSystem(user)

          setAuthState({
            user,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          })
        } else {
          console.log("🔐 No user found in SDK context")
          setAuthState({
            user: null,
            isAuthenticated: false,
            isLoading: false,
            error: "No user found",
          })
        }
      } catch (error) {
        console.error("🔐 Authentication error:", error)
        setAuthState({
          user: null,
          isAuthenticated: false,
          isLoading: false,
          error: error instanceof Error ? error.message : "Authentication failed",
        })
      }
    }

    initializeAuth()
  }, [sdk])

  // Initialize user in points system
  const initializeUserInPointsSystem = async (user: User) => {
    try {
      console.log("🎯 Initializing user in points system:", user.fid)

      // Get connected wallet address if available
      let walletAddress = null
      try {
        if (sdk && typeof sdk.wallet?.getEthereumProvider === "function") {
          const provider = await sdk.wallet.getEthereumProvider()
          if (provider && typeof provider.request === "function") {
            const accounts = await provider.request({ method: "eth_accounts" })
            if (accounts && accounts.length > 0) {
              walletAddress = accounts[0]
              console.log("🔗 Connected wallet:", walletAddress)
            }
          }
        }
      } catch (walletError) {
        console.log("🔗 No wallet connected or error getting wallet:", walletError)
      }

      // Initialize user with profile and wallet info
      const response = await authFetch(sdk, "/api/auth/points", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fid: user.fid,
          activityType: "daily_login",
          metadata: {
            username: user.username,
            displayName: user.displayName,
            pfpUrl: user.pfpUrl,
            custodyAddress: user.custodyAddress,
            walletAddress: walletAddress,
            timestamp: Date.now(),
          },
        }),
      })

      if (response.ok) {
        const result = await response.json()
        console.log("🎯 User initialized in points system:", result)
      } else {
        console.error("🎯 Failed to initialize user in points system:", response.status)
      }
    } catch (error) {
      console.error("🎯 Error initializing user in points system:", error)
    }
  }

  // Make authenticated requests with a Farcaster Quick Auth token
  const makeAuthenticatedRequest = useCallback(
    async (url: string, options: RequestInit = {}) => {
      if (!authState.isAuthenticated || !authState.user) {
        throw new Error("User not authenticated")
      }

      // Quick Auth JWT (verified server-side); X-User-FID is no longer trusted
      return authFetch(sdk, url, options)
    },
    [authState.isAuthenticated, authState.user, sdk],
  )

  return {
    user: authState.user,
    isAuthenticated: authState.isAuthenticated,
    isLoading: authState.isLoading,
    error: authState.error,
    makeAuthenticatedRequest,
  }
}
