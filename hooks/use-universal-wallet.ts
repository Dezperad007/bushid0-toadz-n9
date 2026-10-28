"use client"

import { useState, useEffect, useCallback } from "react"

interface UniversalWalletState {
  isConnected: boolean
  address: string | null
  chainId: number | null
  walletType: "coinbase" | "farcaster" | "injected" | null
  isLoading: boolean
  error: string | null
  capabilities: string[]
  platform: {
    isFarcaster: boolean
    isCoinbase: boolean
    isMobile: boolean
  }
}

interface WalletConnection {
  address: string
  chainId: number
  walletType: "coinbase" | "farcaster" | "injected"
}

export function useUniversalWallet() {
  const [state, setState] = useState<UniversalWalletState>({
    isConnected: false,
    address: null,
    chainId: null,
    walletType: null,
    isLoading: false,
    error: null,
    capabilities: [],
    platform: {
      isFarcaster: false,
      isCoinbase: false,
      isMobile: false,
    },
  })

  // Detect platform and capabilities
  useEffect(() => {
    const detectPlatform = () => {
      const userAgent = navigator.userAgent.toLowerCase()
      const isFarcaster = userAgent.includes("farcaster") || userAgent.includes("warpcast")
      const isCoinbase = userAgent.includes("coinbase") || !!(window as any).ethereum?.isCoinbaseWallet
      const isMobile = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/.test(userAgent)

      setState((prev) => ({
        ...prev,
        platform: { isFarcaster, isCoinbase, isMobile },
      }))

      console.log("🔍 Platform detection:", { isFarcaster, isCoinbase, isMobile })
    }

    detectPlatform()
  }, [])

  // Auto-connect if wallet is available
  useEffect(() => {
    const autoConnect = async () => {
      try {
        // Check for Coinbase Wallet
        if ((window as any).ethereum?.isCoinbaseWallet) {
          console.log("🔵 Coinbase Wallet detected, attempting auto-connect...")
          const accounts = await (window as any).ethereum.request({ method: "eth_accounts" })
          if (accounts.length > 0) {
            const chainId = await (window as any).ethereum.request({ method: "eth_chainId" })
            setState((prev) => ({
              ...prev,
              isConnected: true,
              address: accounts[0],
              chainId: Number.parseInt(chainId, 16),
              walletType: "coinbase",
            }))
            console.log("✅ Auto-connected to Coinbase Wallet:", accounts[0])
          }
        }
        // Check for other injected wallets
        else if ((window as any).ethereum) {
          console.log("🔗 Injected wallet detected...")
          const accounts = await (window as any).ethereum.request({ method: "eth_accounts" })
          if (accounts.length > 0) {
            const chainId = await (window as any).ethereum.request({ method: "eth_chainId" })
            setState((prev) => ({
              ...prev,
              isConnected: true,
              address: accounts[0],
              chainId: Number.parseInt(chainId, 16),
              walletType: "injected",
            }))
            console.log("✅ Auto-connected to injected wallet:", accounts[0])
          }
        }
      } catch (error) {
        console.error("Auto-connect failed:", error)
      }
    }

    // Delay auto-connect to ensure page is loaded
    const timer = setTimeout(autoConnect, 1000)
    return () => clearTimeout(timer)
  }, [])

  const connectWallet = useCallback(async (): Promise<WalletConnection | null> => {
    try {
      setState((prev) => ({ ...prev, isLoading: true, error: null }))

      // Try Coinbase Wallet first
      if ((window as any).ethereum?.isCoinbaseWallet) {
        console.log("🔵 Connecting to Coinbase Wallet...")
        const accounts = await (window as any).ethereum.request({ method: "eth_requestAccounts" })
        const chainId = await (window as any).ethereum.request({ method: "eth_chainId" })

        const connection: WalletConnection = {
          address: accounts[0],
          chainId: Number.parseInt(chainId, 16),
          walletType: "coinbase",
        }

        setState((prev) => ({
          ...prev,
          isConnected: true,
          address: connection.address,
          chainId: connection.chainId,
          walletType: connection.walletType,
          isLoading: false,
        }))

        console.log("✅ Connected to Coinbase Wallet:", connection)
        return connection
      }
      // Try other injected wallets
      else if ((window as any).ethereum) {
        console.log("🔗 Connecting to injected wallet...")
        const accounts = await (window as any).ethereum.request({ method: "eth_requestAccounts" })
        const chainId = await (window as any).ethereum.request({ method: "eth_chainId" })

        const connection: WalletConnection = {
          address: accounts[0],
          chainId: Number.parseInt(chainId, 16),
          walletType: "injected",
        }

        setState((prev) => ({
          ...prev,
          isConnected: true,
          address: connection.address,
          chainId: connection.chainId,
          walletType: connection.walletType,
          isLoading: false,
        }))

        console.log("✅ Connected to injected wallet:", connection)
        return connection
      } else {
        throw new Error("No wallet detected. Please install Coinbase Wallet or another Web3 wallet.")
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Failed to connect wallet"
      setState((prev) => ({
        ...prev,
        isLoading: false,
        error: errorMessage,
      }))
      console.error("❌ Wallet connection failed:", error)
      return null
    }
  }, [])

  const switchToBase = useCallback(async (): Promise<boolean> => {
    try {
      if (!state.isConnected || !(window as any).ethereum) {
        throw new Error("Wallet not connected")
      }

      console.log("🔄 Switching to Base network...")

      // Base network parameters
      const baseNetwork = {
        chainId: "0x2105", // 8453 in hex
        chainName: "Base",
        nativeCurrency: {
          name: "Ethereum",
          symbol: "ETH",
          decimals: 18,
        },
        rpcUrls: ["https://mainnet.base.org"],
        blockExplorerUrls: ["https://basescan.org"],
      }

      try {
        // Try to switch to Base
        await (window as any).ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: baseNetwork.chainId }],
        })
      } catch (switchError: any) {
        // If Base is not added, add it
        if (switchError.code === 4902) {
          await (window as any).ethereum.request({
            method: "wallet_addEthereumChain",
            params: [baseNetwork],
          })
        } else {
          throw switchError
        }
      }

      // Update state
      setState((prev) => ({
        ...prev,
        chainId: 8453,
      }))

      console.log("✅ Switched to Base network")
      return true
    } catch (error) {
      console.error("❌ Failed to switch to Base:", error)
      setState((prev) => ({
        ...prev,
        error: error instanceof Error ? error.message : "Failed to switch network",
      }))
      return false
    }
  }, [state.isConnected])

  const disconnect = useCallback(() => {
    setState({
      isConnected: false,
      address: null,
      chainId: null,
      walletType: null,
      isLoading: false,
      error: null,
      capabilities: [],
      platform: state.platform,
    })
    console.log("🔌 Wallet disconnected")
  }, [state.platform])

  // Listen for account and network changes
  useEffect(() => {
    if ((window as any).ethereum) {
      const handleAccountsChanged = (accounts: string[]) => {
        if (accounts.length === 0) {
          disconnect()
        } else {
          setState((prev) => ({
            ...prev,
            address: accounts[0],
          }))
        }
      }

      const handleChainChanged = (chainId: string) => {
        setState((prev) => ({
          ...prev,
          chainId: Number.parseInt(chainId, 16),
        }))
      }
      ;(window as any).ethereum.on("accountsChanged", handleAccountsChanged)
      ;(window as any).ethereum.on("chainChanged", handleChainChanged)

      return () => {
        ;(window as any).ethereum.removeListener("accountsChanged", handleAccountsChanged)
        ;(window as any).ethereum.removeListener("chainChanged", handleChainChanged)
      }
    }
  }, [disconnect])

  return {
    ...state,
    connectWallet,
    switchToBase,
    disconnect,
    isOnBase: state.chainId === 8453,
  }
}
