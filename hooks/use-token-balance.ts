"use client"

import { useState, useEffect, useCallback } from "react"
import { ethers } from "ethers"

const ERC20_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
]

interface TokenBalance {
  balance: string
  decimals: number
  symbol: string
  name: string
  isLoading: boolean
  error: string | null
  contractAddress?: string
}

export function useTokenBalance(walletProvider: any, userAddress: string | null, tokenAddress: string) {
  const [tokenData, setTokenData] = useState<TokenBalance>({
    balance: "0",
    decimals: 18,
    symbol: "",
    name: "",
    isLoading: false,
    error: null,
  })

  const fetchBalance = useCallback(async () => {
    if (!userAddress || !tokenAddress || !walletProvider) {
      setTokenData((prev) => ({ ...prev, isLoading: false, error: "Wallet not connected" }))
      return
    }

    try {
      setTokenData((prev) => ({ ...prev, isLoading: true, error: null }))

      // Use the Farcaster wallet provider directly (no external RPC)
      const provider = new ethers.BrowserProvider(walletProvider)
      const contract = new ethers.Contract(tokenAddress, ERC20_ABI, provider)

      console.log(`Fetching balance for ${tokenAddress} using wallet provider...`)

      // Fetch token data using wallet provider only
      const [balance, decimals, symbol, name] = await Promise.all([
        contract.balanceOf(userAddress),
        contract.decimals(),
        contract.symbol(),
        contract.name(),
      ])

      const formattedBalance = ethers.formatUnits(balance, decimals)

      console.log(`Token ${symbol} balance: ${formattedBalance}`)

      setTokenData({
        balance: formattedBalance,
        decimals: Number(decimals),
        symbol,
        name,
        isLoading: false,
        error: null,
        contractAddress: tokenAddress,
      })
    } catch (error) {
      console.error(`Failed to fetch ${tokenAddress} balance:`, error)

      let errorMessage = "Failed to load balance"
      if (error instanceof Error) {
        if (error.message.includes("missing revert data") || error.message.includes("CALL_EXCEPTION")) {
          errorMessage = "Contract not found"
        } else if (error.message.includes("network")) {
          errorMessage = "Network error"
        } else if (error.message.includes("timeout")) {
          errorMessage = "Request timeout"
        } else {
          errorMessage = "Contract error"
        }
      }

      setTokenData((prev) => ({
        ...prev,
        isLoading: false,
        error: errorMessage,
        balance: "0",
        symbol: prev.symbol || "UNKNOWN",
        name: prev.name || "Unknown Token",
      }))
    }
  }, [userAddress, tokenAddress, walletProvider])

  useEffect(() => {
    fetchBalance()
  }, [fetchBalance])

  return { ...tokenData, refetch: fetchBalance }
}
