"use client"

import { useState, useCallback } from "react"

interface TokenBalanceData {
  tobyBalance: string
  taboshiBalance: string
  patienceBalance: string
  tobySymbol: string
  taboshiSymbol: string
  patienceSymbol: string
  userAddress: string
  source: string
  lastUpdated: Date
  tokensFound: number
  taboshiCandidates: number
  patienceCandidates: number
}

export function useServerTokenBalance() {
  const [data, setData] = useState<TokenBalanceData | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchBalances = useCallback(async (userAddress: string, forceRefresh = false) => {
    if (!userAddress) return

    try {
      setIsLoading(true)
      setError(null)

      console.log("🔄 Fetching server token balances for:", userAddress)

      const response = await fetch("/api/wallet-balances", {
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
        throw new Error(`Server balance API error: ${response.status}`)
      }

      const balanceData = await response.json()

      if (!balanceData.success) {
        throw new Error(balanceData.error || "Failed to fetch balances")
      }

      const processedData: TokenBalanceData = {
        tobyBalance: balanceData.tobyBalance,
        taboshiBalance: balanceData.taboshiBalance,
        patienceBalance: balanceData.patienceBalance,
        tobySymbol: balanceData.tobySymbol,
        taboshiSymbol: balanceData.taboshiSymbol,
        patienceSymbol: balanceData.patienceSymbol,
        userAddress: balanceData.userAddress,
        source: balanceData.source,
        lastUpdated: new Date(balanceData.lastUpdated),
        tokensFound: balanceData.tokensFound,
        taboshiCandidates: balanceData.taboshiCandidates,
        patienceCandidates: balanceData.patienceCandidates,
      }

      setData(processedData)

      console.log("✅ Server token balances updated:", {
        toby: processedData.tobyBalance,
        taboshi: processedData.taboshiBalance,
        patience: processedData.patienceBalance,
        source: processedData.source,
      })

      return processedData
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Unknown error"
      console.error("❌ Server balance fetch error:", errorMessage)
      setError(errorMessage)
      return null
    } finally {
      setIsLoading(false)
    }
  }, [])

  return {
    // Balance data
    tobyBalance: data?.tobyBalance || "0",
    taboshiBalance: data?.taboshiBalance || "0",
    patienceBalance: data?.patienceBalance || "0",
    tobySymbol: data?.tobySymbol || "TOBY",
    taboshiSymbol: data?.taboshiSymbol || "TABOSHI",
    patienceSymbol: data?.patienceSymbol || "#patience",
    userAddress: data?.userAddress || "",
    source: data?.source || "",
    lastUpdated: data?.lastUpdated || null,
    tokensFound: data?.tokensFound || 0,
    taboshiCandidates: data?.taboshiCandidates || 0,
    patienceCandidates: data?.patienceCandidates || 0,
    // State
    isLoading,
    error,
    // Actions
    fetchBalances,
  }
}
