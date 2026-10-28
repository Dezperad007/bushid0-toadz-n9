"use client"

import { useState, useCallback } from "react"

interface TokenBalance {
  balance: string
  symbol: string
  name: string
  decimals: number
  contractAddress: string
}

interface CoinbaseBalanceData {
  ethBalance: string
  tobyBalance: TokenBalance | null
  taboshiBalance: TokenBalance | null
  patienceBalance: TokenBalance | null
  userAddress: string
  source: string
  lastUpdated: Date
}

export function useCoinbaseBalances() {
  const [data, setData] = useState<CoinbaseBalanceData | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchBalances = useCallback(async (userAddress: string, forceRefresh = false): Promise<CoinbaseBalanceData | null> => {
    if (!userAddress) return null

    try {
      setIsLoading(true)
      setError(null)

      console.log("🔄 Fetching Coinbase balances for:", userAddress)

      const response = await fetch("/api/coinbase-balances", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userAddress,
          forceRefresh,
        }),
      })

      if (!response.ok) {
        throw new Error(`Coinbase balance API error: ${response.status}`)
      }

      const balanceData = await response.json()

      if (!balanceData.success) {
        throw new Error(balanceData.error || "Failed to fetch Coinbase balances")
      }

      const processedData: CoinbaseBalanceData = {
        ethBalance: balanceData.ethBalance || "0",
        tobyBalance: balanceData.tobyBalance || null,
        taboshiBalance: balanceData.taboshiBalance || null,
        patienceBalance: balanceData.patienceBalance || null,
        userAddress: balanceData.userAddress,
        source: balanceData.source,
        lastUpdated: new Date(balanceData.lastUpdated),
      }

      setData(processedData)

      console.log("✅ Coinbase balances updated:", {
        eth: processedData.ethBalance,
        toby: processedData.tobyBalance?.balance || "0",
        taboshi: processedData.taboshiBalance?.balance || "0",
        patience: processedData.patienceBalance?.balance || "0",
        source: processedData.source,
      })

      return processedData
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Unknown error"
      console.error("❌ Coinbase balance fetch error:", errorMessage)
      setError(errorMessage)
      return null
    } finally {
      setIsLoading(false)
    }
  }, [])

  return {
    // Balance data
    ethBalance: data?.ethBalance || "0",
    tobyBalance: data?.tobyBalance || null,
    taboshiBalance: data?.taboshiBalance || null,
    patienceBalance: data?.patienceBalance || null,
    userAddress: data?.userAddress || "",
    source: data?.source || "",
    lastUpdated: data?.lastUpdated || null,
    // State
    isLoading,
    error,
    // Actions
    fetchBalances,
  }
}
