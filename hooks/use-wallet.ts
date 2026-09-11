"use client"

import { useState, useEffect, useCallback } from "react"
// @ts-ignore - try miniapp-sdk first, fall back to frame-sdk
type SDK = any

export interface WalletState {
  address: string | null
  isConnected: boolean
  isLoading: boolean
  chainId: number | null
  walletType: "coinbase" | "farcaster" | null
  preferredWallet: "coinbase" | "farcaster"
  baseAppProfile: any | null
  isHydrated: boolean
}

const WALLET_STORAGE_KEY = "toby_wallet_state"
// Fired whenever any useWallet instance persists or clears the wallet so every other
// instance on the page (e.g. the layout-level agent) picks up the change immediately.
const WALLET_SYNC_EVENT = "toby-wallet-sync"

const readStoredWallet = (): Pick<WalletState, "address" | "chainId" | "walletType"> | null => {
  try {
    const stored = localStorage.getItem(WALLET_STORAGE_KEY)
    if (!stored) return null
    const parsed = JSON.parse(stored)
    if (!parsed?.address) return null
    return { address: parsed.address, chainId: parsed.chainId || null, walletType: parsed.walletType || null }
  } catch {
    return null
  }
}

const DEFAULT_STATE: WalletState = {
  address: null,
  isConnected: false,
  isLoading: false,
  chainId: null,
  walletType: null,
  preferredWallet: "coinbase",
  baseAppProfile: null,
  isHydrated: false,
}

export function useWallet(sdk: SDK | null, isFarcasterEnv = false) {
  const [state, setState] = useState<WalletState>(DEFAULT_STATE)
  const [isHydrated, setIsHydrated] = useState(false)
  
  // Restore persisted wallet state on mount (client-side only to avoid hydration issues)
  useEffect(() => {
    if (isHydrated) return
    setIsHydrated(true)
    
    try {
      const stored = localStorage.getItem(WALLET_STORAGE_KEY)
      if (stored) {
        const parsed = JSON.parse(stored)
        if (parsed.address) {
          setState(prev => ({
            ...prev,
            address: parsed.address,
            isConnected: true,
            chainId: parsed.chainId || null,
            walletType: parsed.walletType || null,
            isHydrated: true,
          }))
          return
        }
      }
    } catch {
      // Ignore localStorage errors
    }
    
    // Mark hydrated even if no stored wallet
    setState(prev => ({ ...prev, isHydrated: true }))
  }, [isHydrated])

  // Keep every useWallet instance in lockstep: when another instance (or another tab)
  // saves or clears the wallet, mirror it here.
  useEffect(() => {
    const syncFromStorage = () => {
      const stored = readStoredWallet()
      setState((prev) => {
        if (stored) {
          if (prev.address === stored.address && prev.isConnected) return prev
          return { ...prev, ...stored, isConnected: true, isHydrated: true }
        }
        if (!prev.isConnected) return prev
        return { ...prev, address: null, isConnected: false, chainId: null, walletType: null }
      })
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === WALLET_STORAGE_KEY) syncFromStorage()
    }

    window.addEventListener(WALLET_SYNC_EVENT, syncFromStorage)
    window.addEventListener("storage", onStorage)
    return () => {
      window.removeEventListener(WALLET_SYNC_EVENT, syncFromStorage)
      window.removeEventListener("storage", onStorage)
    }
  }, [])

  const switchToBase = useCallback(async (): Promise<boolean> => {
    try {
      // Try Farcaster SDK first if available
      if (sdk && state.walletType === "farcaster") {
        try {
          const provider = await sdk.wallet.getEthereumProvider()

          if (provider && typeof provider.request === "function") {
            try {
              await provider.request({
                method: "wallet_switchEthereumChain",
                params: [{ chainId: "0x2105" }],
              })

              setState((prev) => ({ ...prev, chainId: 8453 }))
              return true
            } catch (switchError: any) {
              if (switchError.code === 4902) {
                await provider.request({
                  method: "wallet_addEthereumChain",
                  params: [
                    {
                      chainId: "0x2105",
                      chainName: "Base",
                      nativeCurrency: {
                        name: "Ethereum",
                        symbol: "ETH",
                        decimals: 18,
                      },
                      rpcUrls: ["https://mainnet.base.org"],
                      blockExplorerUrls: ["https://basescan.org"],
                    },
                  ],
                })

                setState((prev) => ({ ...prev, chainId: 8453 }))
                return true
              }
              throw switchError
            }
          }
        } catch (error) {
          // Farcaster SDK failed, fall through to window.ethereum
        }
      }

      // Fallback to window.ethereum
      if (typeof window !== "undefined" && (window as any).ethereum) {
        const provider = (window as any).ethereum

        try {
          await provider.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: "0x2105" }],
          })

          setState((prev) => ({ ...prev, chainId: 8453 }))
          return true
        } catch (switchError: any) {
          if (switchError.code === 4902) {
            try {
              await provider.request({
                method: "wallet_addEthereumChain",
                params: [
                  {
                    chainId: "0x2105",
                    chainName: "Base",
                    nativeCurrency: {
                      name: "Ethereum",
                      symbol: "ETH",
                      decimals: 18,
                    },
                    rpcUrls: ["https://mainnet.base.org"],
                    blockExplorerUrls: ["https://basescan.org"],
                  },
                ],
              })

              setState((prev) => ({ ...prev, chainId: 8453 }))
              return true
            } catch (addError) {
              console.error("Error adding Base network:", addError)
              return false
            }
          }

          console.error("Error switching to Base:", switchError)
          return false
        }
      }

      return false
    } catch (error) {
      console.error("Switch to Base error:", error)
      return false
    }
  }, [sdk, state.walletType])

  useEffect(() => {
    // Don't run auto-connect until hydration is complete
    if (!isHydrated) return
    
    let mounted = true
    
    const autoConnect = async () => {
      // If we have a stored address, verify it's still connected
      const storedAddress = state.address
      
      // In Farcaster environment, use SDK's getEthereumProvider (it doesn't prompt in Farcaster)
      // In Base App/Coinbase environment, use window.ethereum only (SDK can prompt there)
      if (isFarcasterEnv && sdk && typeof sdk.wallet?.getEthereumProvider === "function") {
        try {
          const provider = await sdk.wallet.getEthereumProvider()
          if (provider && typeof provider.request === "function") {
            // Only use eth_accounts (doesn't prompt) - NOT eth_requestAccounts
            const accounts = await provider.request({ method: "eth_accounts" })
            
            if (accounts && accounts.length > 0 && mounted) {
              const chainIdHex = await provider.request({ method: "eth_chainId" })
              const chainId = typeof chainIdHex === "string" ? Number.parseInt(chainIdHex, 16) : chainIdHex
              
              console.log("[v0] Farcaster auto-connect via SDK:", accounts[0])
              setState((prev) => ({
                ...prev,
                address: accounts[0],
                isConnected: true,
                chainId,
                walletType: "farcaster",
                isHydrated: true,
              }))
              
              if (chainId !== 8453) {
                await switchToBase()
              }
              return
            }
          }
        } catch (error) {
          console.log("[v0] Farcaster SDK auto-connect failed:", error)
        }
      }
      
      // For Base App/Coinbase/Web: use window.ethereum only (avoids prompts)
      if (typeof window !== "undefined") {
        const provider = (window as any).ethereum

        if (provider) {
          try {
            // First try eth_accounts (doesn't prompt - returns [] if not connected)
            let accounts = await provider.request({ method: "eth_accounts" })

            // NOTE: We do NOT call eth_requestAccounts here because it prompts the user.
            // The wallet should already be connected from a previous session.
            // If accounts is empty, the user needs to manually connect via the Connect button.

            if (accounts && accounts.length > 0 && mounted) {
              const chainId = await provider.request({ method: "eth_chainId" })
              const chainIdDecimal = Number.parseInt(chainId, 16)

              console.log("[v0] Connected via window.ethereum:", accounts[0])
              setState((prev) => ({
                ...prev,
                address: accounts[0],
                isConnected: true,
                chainId: chainIdDecimal,
                walletType: "coinbase",
                isHydrated: true,
              }))

              if (chainIdDecimal !== 8453) {
                await switchToBase()
              }
              return
            }
          } catch (error) {
            console.log("[v0] window.ethereum auto-connect failed:", error)
          }
        }
      }
      
      // IMPORTANT: Do NOT clear a persisted wallet just because auto-connect
      // couldn't verify it here. In the v0 preview (and any plain browser tab)
      // there is no injected provider, so `eth_accounts` returns nothing -- but
      // that does NOT mean the user disconnected. Wiping it here was the regression
      // that made "Available Points" show "---" on reload. Genuine disconnects are
      // handled by the `disconnectWallet` button and the `accountsChanged` listener
      // (both of which fire on a real provider event). So we simply keep the stored
      // address and just mark hydration complete.
      if (storedAddress && mounted) {
        setState((prev) => ({ ...prev, isHydrated: true }))
      }
    }

    // Run auto-connect quickly - if we have stored state, run immediately
    // Otherwise delay slightly to ensure providers are ready
    const delay = state.address ? 100 : 300
    const timer = setTimeout(autoConnect, delay)
    
    return () => {
      mounted = false
      clearTimeout(timer)
    }
  }, [sdk, switchToBase, isFarcasterEnv, isHydrated, state.address])

  // Persist wallet state to localStorage and notify sibling instances.
  // Wait for hydration so a freshly-mounted instance's empty default state
  // can't wipe a wallet another instance already saved.
  useEffect(() => {
    if (typeof window === "undefined" || !state.isHydrated) return

    const existing = readStoredWallet()

    if (state.address && state.isConnected) {
      if (existing?.address === state.address && existing.chainId === state.chainId && existing.walletType === state.walletType) return
      localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify({
        address: state.address,
        chainId: state.chainId,
        walletType: state.walletType,
      }))
      window.dispatchEvent(new Event(WALLET_SYNC_EVENT))
    } else if (!state.isConnected && existing) {
      localStorage.removeItem(WALLET_STORAGE_KEY)
      window.dispatchEvent(new Event(WALLET_SYNC_EVENT))
    }
  }, [state.address, state.isConnected, state.chainId, state.walletType, state.isHydrated])

  // Monitor chain changes
  useEffect(() => {
    const setupListeners = async () => {
      // Setup Farcaster SDK listeners
      if (sdk && state.walletType === "farcaster") {
        try {
          const provider = await sdk.wallet.getEthereumProvider()

          if (provider) {
            const handleChainChanged = (chainIdHex: string) => {
              const chainId = typeof chainIdHex === "string" ? Number.parseInt(chainIdHex, 16) : chainIdHex
              setState((prev) => ({ ...prev, chainId }))

              if (chainId !== 8453 && state.isConnected) {
                setTimeout(() => switchToBase(), 1000)
              }
            }

            const handleAccountsChanged = (accounts: string[]) => {
              if (accounts.length === 0) {
                setState((prev) => ({
                  ...prev,
                  address: null,
                  isConnected: false,
                  chainId: null,
                  walletType: null,
                }))
              } else {
                setState((prev) => ({
                  ...prev,
                  address: accounts[0],
                  isConnected: true,
                }))
              }
            }

            if (typeof provider.on === "function") {
              provider.on("chainChanged", handleChainChanged)
              provider.on("accountsChanged", handleAccountsChanged)

              return () => {
                if (typeof provider.removeListener === "function") {
                  provider.removeListener("chainChanged", handleChainChanged)
                  provider.removeListener("accountsChanged", handleAccountsChanged)
                }
              }
            }
          }
        } catch (error) {
          // Failed to setup listeners
        }
      }

      // Setup window.ethereum listeners
      if (typeof window !== "undefined" && (window as any).ethereum && state.walletType === "coinbase") {
        const provider = (window as any).ethereum

        const handleChainChanged = (chainIdHex: string) => {
          const chainId = Number.parseInt(chainIdHex, 16)
          setState((prev) => ({ ...prev, chainId }))

          if (chainId !== 8453 && state.isConnected) {
            setTimeout(() => switchToBase(), 1000)
          }
        }

        const handleAccountsChanged = (accounts: string[]) => {
          if (accounts.length === 0) {
            setState((prev) => ({
              ...prev,
              address: null,
              isConnected: false,
              chainId: null,
              walletType: null,
            }))
          } else {
            setState((prev) => ({
              ...prev,
              address: accounts[0],
              isConnected: true,
            }))
          }
        }

        provider.on("chainChanged", handleChainChanged)
        provider.on("accountsChanged", handleAccountsChanged)

        return () => {
          provider.removeListener("chainChanged", handleChainChanged)
          provider.removeListener("accountsChanged", handleAccountsChanged)
        }
      }
    }

    setupListeners()
  }, [sdk, state.isConnected, state.walletType, switchToBase])

  const connectWallet = useCallback(async (): Promise<{
    address: string
    chainId: number
    walletType: "coinbase" | "farcaster"
  } | null> => {
    setState((prev) => ({ ...prev, isLoading: true }))

    try {
      // Strategy 1: Try window.ethereum (Coinbase Wallet browser, Base App injected provider)
      if (typeof window !== "undefined" && (window as any).ethereum) {
        const provider = (window as any).ethereum

        try {
          const accounts = await provider.request({ method: "eth_requestAccounts" })

          if (accounts && accounts.length > 0) {
            const address = accounts[0]
            const chainIdHex = await provider.request({ method: "eth_chainId" })
            const chainId = Number.parseInt(chainIdHex, 16)

            setState((prev) => ({
              ...prev,
              address,
              isConnected: true,
              chainId,
              walletType: "coinbase",
              isLoading: false,
              isHydrated: true,
            }))

            if (chainId !== 8453) {
              await switchToBase()
            }

            return { address, chainId: 8453, walletType: "coinbase" }
          }
        } catch (providerError) {
          // Fall through to Farcaster SDK
        }
      }

      // Strategy 2: Try Farcaster SDK provider (Base App also exposes this)
      if (sdk && typeof sdk.wallet?.getEthereumProvider === "function") {
        try {
          const provider = await sdk.wallet.getEthereumProvider()

          if (provider && typeof provider.request === "function") {
            const accounts = await provider.request({ method: "eth_requestAccounts" })

            if (accounts && accounts.length > 0) {
              const address = accounts[0]
              const chainIdHex = await provider.request({ method: "eth_chainId" })
              const chainId = typeof chainIdHex === "string" ? Number.parseInt(chainIdHex, 16) : chainIdHex

              const walletType = isFarcasterEnv ? "farcaster" : "coinbase"

              setState((prev) => ({
                ...prev,
                address,
                isConnected: true,
                chainId,
                walletType,
                isLoading: false,
                isHydrated: true,
              }))

              if (chainId !== 8453) {
                await switchToBase()
              }

              return { address, chainId: 8453, walletType }
            }
          }
        } catch (farcasterError) {
          // Farcaster SDK connect failed
        }
      }

      // Strategy 3: Deep-link to Coinbase Wallet on mobile
      const userAgent = typeof navigator !== "undefined" ? navigator.userAgent.toLowerCase() : ""
      const isMobile = /android|iphone|ipad/.test(userAgent)

      if (isMobile && typeof window !== "undefined") {
        setState((prev) => ({ ...prev, isLoading: false }))
        const currentUrl = window.location.href
        window.location.href = `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(currentUrl)}`
        await new Promise((resolve) => setTimeout(resolve, 2000))
        throw new Error("Redirecting to Coinbase Wallet...")
      }

      throw new Error("No wallet available. Please install Coinbase Wallet.")
    } catch (error) {
      setState((prev) => ({ ...prev, isLoading: false }))
      if (error instanceof Error) throw error
      throw new Error("Failed to connect wallet. Please try again.")
    }
  }, [sdk, switchToBase])

  const disconnectWallet = useCallback(async () => {
    // Clear persisted state
    if (typeof window !== "undefined") {
      localStorage.removeItem(WALLET_STORAGE_KEY)
      window.dispatchEvent(new Event(WALLET_SYNC_EVENT))
    }
    
    setState({
      address: null,
      isConnected: false,
      isLoading: false,
      chainId: null,
      walletType: null,
      preferredWallet: "coinbase",
      baseAppProfile: null,
      isHydrated: true,
    })
  }, [])

  return {
    ...state,
    connectWallet,
    disconnectWallet,
    switchToBase,
  }
}
