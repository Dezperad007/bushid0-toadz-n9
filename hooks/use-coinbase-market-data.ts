"use client"

import { useState, useCallback } from "react"

interface TokenData {
  /** Exact on-chain holder count, or null when the explorer was unavailable. */
  holders: number | null
  holdersAccurate?: boolean
  holdersChange24h?: number
  holdersChange7d?: number
  holdersChange30d?: number
  marketCap: number | null
  fdv?: number | null
  price: number | null
  volume24h: number | null
  liquidityUsd?: number | null
  priceChange24h: number | null
  priceChange7d?: number | null
  priceChange30d?: number | null
  sources?: string[]
}

interface MarketDataResponse {
  success: boolean
  tobyData: TokenData
  taboshiData: TokenData
  patienceData: TokenData
  source: string
  lastUpdated: Date
}

/**
 * Live ecosystem market data. On failure this returns `null` instead of a
 * fabricated fallback so the UI never displays numbers that aren't real.
 */
export function useCoinbaseMarketData() {
  const [data, setData] = useState<MarketDataResponse | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const refresh = useCallback(async (forceRefresh = false): Promise<MarketDataResponse | null> => {
    try {
      setIsLoading(true)
      setError(null)

      const response = await fetch("/api/coinbase-market-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshCache: forceRefresh }),
        signal: AbortSignal.timeout(20000),
      })

      if (!response.ok) {
        throw new Error(`Market data API failed: ${response.status}`)
      }

      const marketData = await response.json()
      if (!marketData.success) {
        throw new Error(marketData.error || "Failed to fetch market data")
      }

      const responseData: MarketDataResponse = { ...marketData, lastUpdated: new Date() }
      setData(responseData)
      setLastUpdated(new Date())
      return responseData
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error"
      setError(message)
      if (forceRefresh) console.error("Market data fetch failed:", message)
      return null
    } finally {
      setIsLoading(false)
    }
  }, [])

  return {
    data,
    isLoading,
    error,
    lastUpdated,
    refresh,
    source: data?.source || "unknown",
  }
}
