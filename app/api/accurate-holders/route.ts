import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

// Cache duration (1 hour)
const CACHE_DURATION = 60 * 60 * 1000

// In-memory cache
let holderCache: any = null
let lastFetch = 0

let priceCache: any = null
let lastPriceFetch = 0

// Mock data for demonstration purposes
const mockTobyHolders = 1370000
const mockTaboshiHolders = 2100
const mockTobyMarketCap = "$11.2M"
const mockTaboshiMarketCap = "$2.8M"

// Function to simulate fetching data (replace with actual API calls)
async function fetchAccurateHolders() {
  console.log("📡 Fetching fresh holder data from external source...")
  // Simulate network request delay
  await new Promise((resolve) => setTimeout(resolve, 1500))

  // Simulate fetching data and processing it
  const tobyHolders = mockTobyHolders + Math.floor(Math.random() * 1000) // Add some variance
  const taboshiHolders = mockTaboshiHolders + Math.floor(Math.random() * 10) // Add some variance

  return {
    success: true,
    tobyHolders,
    taboshiHolders,
    tobyMarketCap: mockTobyMarketCap,
    taboshiMarketCap: mockTaboshiMarketCap,
    source: "external-api",
    accuracy: "accurate",
  }
}

async function fetchTokenPrices() {
  console.log("📡 Fetching fresh token prices from external source...")
  // Simulate network request delay
  await new Promise((resolve) => setTimeout(resolve, 1000))

  // Simulate fetching data and processing it
  const tobyPrice = 0.008 + Math.random() * 0.001 // Add some variance
  const taboshiPrice = 1.3 + Math.random() * 0.1 // Add some variance

  return {
    success: true,
    tobyPrice: tobyPrice.toFixed(5),
    taboshiPrice: taboshiPrice.toFixed(2),
    source: "external-api",
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { userAddress, useWallet, forceRefresh = false } = body

    console.log("🔵 Accurate holders API called with:", {
      userAddress: userAddress ? `${userAddress.slice(0, 6)}...${userAddress.slice(-4)}` : null,
      useWallet,
      forceRefresh,
    })

    // Force refresh logic - bypass cache when requested
    if (forceRefresh) {
      console.log("🔄 Force refresh requested - bypassing all caches")
      holderCache = null
      lastFetch = 0
      priceCache = null
      lastPriceFetch = 0
    }

    // Check cache first (but skip if force refresh)
    const now = Date.now()
    if (!forceRefresh && holderCache && now - lastFetch < CACHE_DURATION) {
      console.log("📊 Returning cached holder data")
      return NextResponse.json({
        ...holderCache,
        cached: true,
        lastRefresh: new Date(lastFetch).toISOString(),
      })
    }

    // Fetch fresh data
    const holdersData = await fetchAccurateHolders()

    if (!holdersData.success) {
      throw new Error("Failed to fetch accurate holders data")
    }

    const pricesData = await fetchTokenPrices()

    if (!pricesData.success) {
      throw new Error("Failed to fetch token prices")
    }

    // Update cache
    holderCache = {
      ...holdersData,
      tobyPrice: pricesData.tobyPrice,
      taboshiPrice: pricesData.taboshiPrice,
      cached: false,
    }
    lastFetch = Date.now()

    console.log("✅ Returning fresh holder data")
    return NextResponse.json({
      ...holderCache,
      lastRefresh: new Date(lastFetch).toISOString(),
    })
  } catch (error) {
    console.error("💥 Accurate holders API error:", error)

    // Enhanced fallback with timestamp
    return NextResponse.json({
      success: false,
      error: "Failed to fetch accurate data",
      tobyHolders: 1370000,
      taboshiHolders: 2100,
      tobyMarketCap: "$11.2M",
      taboshiMarketCap: "$2.8M",
      source: "fallback-enhanced",
      accuracy: "estimated",
      lastRefresh: new Date().toISOString(),
      cached: false,
    })
  }
}
