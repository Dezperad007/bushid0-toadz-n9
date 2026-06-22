import { type NextRequest, NextResponse } from "next/server"

// Extended token address mappings for Base (popular tokens)
const TOKEN_ADDRESSES: Record<string, string> = {
  // Native & Wrapped
  ETH: "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE",
  WETH: "0x4200000000000000000000000000000000000006",
  // Stablecoins
  USDC: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  USDbC: "0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA",
  DAI: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb",
  // Bushido Toadz Ecosystem
  TOBY: "0xb8d98a102b0079b69ffbc760c8d857a31653e56e",
  TABOSHI: "0x0c03ce270b4826ec62e7dd007f0b716068639f7b",
  PATIENCE: "0xc7ed5c24f254bfde1e03c6fb1904cad5e8aaa50a",
  // Popular Base Tokens
  BRETT: "0x532f27101965dd16442E59d40670FaF5eBB142E4",
  DEGEN: "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed",
  TOSHI: "0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4",
  AERO: "0x940181a94A35A4569E4529A3CDfB74e38FD98631",
  HIGHER: "0x0578d8A44db98B23BF096A382e016e29a5Ce0ffe",
  WELL: "0xA88594D404727625A9437C3f886C7643872296AE",
  cbETH: "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22",
  rETH: "0xB6fe221Fe9EeF5aBa221c348bA20A1Bf5e73624c",
}

// Cache for ETH price
let cachedEthPrice: { price: number; timestamp: number } | null = null

// Get live ETH price from CoinGecko
async function getEthPrice(): Promise<number> {
  // Use cached price if less than 60 seconds old
  if (cachedEthPrice && Date.now() - cachedEthPrice.timestamp < 60000) {
    return cachedEthPrice.price
  }
  
  try {
    const response = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd')
    const data = await response.json()
    const price = data?.ethereum?.usd || 3400
    cachedEthPrice = { price, timestamp: Date.now() }
    return price
  } catch {
    return cachedEthPrice?.price || 3400
  }
}

// DexScreener API for price estimation
async function getDexScreenerPrice(tokenAddress: string): Promise<number | null> {
  try {
    const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`)
    if (!response.ok) return null
    const data = await response.json()
    if (data.pairs && data.pairs.length > 0) {
      return parseFloat(data.pairs[0].priceUsd)
    }
    return null
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams
    let sellToken = searchParams.get("sellToken") || ""
    let buyToken = searchParams.get("buyToken") || ""
    const sellAmount = searchParams.get("sellAmount")
    const chainId = searchParams.get("chainId") || "8453" // Default to Base

    if (!sellToken || !buyToken || !sellAmount) {
      return NextResponse.json(
        { error: "Missing required parameters: sellToken, buyToken, sellAmount" },
        { status: 400 }
      )
    }

    // Normalize token symbols to addresses
    const sellTokenNormalized = TOKEN_ADDRESSES[sellToken.toUpperCase()] || sellToken
    const buyTokenNormalized = TOKEN_ADDRESSES[buyToken.toUpperCase()] || buyToken

    // Use DexScreener to get price estimates (reliable, no API key required)
    
    console.log("[v0] Getting price estimate from DexScreener...")
    const ethPrice = await getEthPrice()
    const sellPrice = sellToken.toUpperCase() === "ETH" || sellToken.toUpperCase() === "WETH" 
      ? ethPrice 
      : await getDexScreenerPrice(sellTokenNormalized)
    const buyPrice = buyToken.toUpperCase() === "ETH" || buyToken.toUpperCase() === "WETH"
      ? ethPrice 
      : await getDexScreenerPrice(buyTokenNormalized)
    
    console.log("[v0] Prices:", { sellToken, sellPrice, buyToken, buyPrice })
    
    if (sellPrice && buyPrice && sellPrice > 0 && buyPrice > 0) {
      // Determine decimals based on token
      const sellDecimals = sellToken.toUpperCase() === "USDC" ? 6 : 18
      const buyDecimals = buyToken.toUpperCase() === "USDC" ? 6 : 18
      
      // Calculate value in USD
      const sellAmountNum = parseFloat(sellAmount) / (10 ** sellDecimals)
      const sellValueUsd = sellAmountNum * sellPrice
      
      // Calculate expected output (with 0.5% slippage buffer)
      const buyAmountNum = (sellValueUsd / buyPrice) * 0.995
      const buyAmountRaw = Math.floor(buyAmountNum * (10 ** buyDecimals))
      
      console.log("[v0] Calculated swap:", { sellAmountNum, sellValueUsd, buyAmountNum, buyAmountRaw })
      
      return NextResponse.json({
        buyAmount: buyAmountRaw.toString(),
        sellAmount,
        price: (sellPrice / buyPrice).toString(),
        estimatedGas: "150000",
        provider: "dexscreener-estimate",
        sellTokenPrice: sellPrice,
        buyTokenPrice: buyPrice,
        warning: "This is a price estimate. Execute via Uniswap or your preferred DEX.",
      })
    }
    
    // If we couldn't get prices, return an error
    return NextResponse.json({
      error: `Unable to get price data for ${sellToken} → ${buyToken}. Try a more common pair.`,
      provider: "none",
    }, { status: 400 })

  } catch (error) {
    console.error("[v0] Quote error:", error)
    return NextResponse.json(
      { error: "Failed to get quote" },
      { status: 500 }
    )
  }
}
