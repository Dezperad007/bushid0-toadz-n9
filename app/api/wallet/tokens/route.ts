import { type NextRequest, NextResponse } from "next/server"

// Known token prices (fallback when price API unavailable)
const KNOWN_PRICES: Record<string, number> = {
  'USDC': 1.0,
  'USDT': 1.0,
  'DAI': 1.0,
  'USDbC': 1.0,
}

// All Base tokens to scan for (expanded list)
const BASE_TOKENS = [
  // Bushido Toadz Ecosystem
  { address: '0xb8d98a102b0079b69ffbc760c8d857a31653e56e', symbol: 'TOBY', name: 'Toby', decimals: 18, logo: '/toby-logo.png' },
  // Verified on-chain. The previous values were wrong: 0x0c03ce…639f7b is the
  // TIG token (unrelated project) and 0xc7ed5c…aaa50a has no code at all, so
  // balances here were reported under the wrong names.
  { address: '0x3a1a33cf4553db61f0db2c1e1721cd480b02789f', symbol: 'TABOSHI', name: 'Taboshi', decimals: 18, logo: '/taboshi-logo.png' },
  { address: '0x6D96f18F00B815B2109A3766E79F6A7aD7785624', symbol: 'PATIENCE', name: 'Patience', decimals: 18, logo: '/patience-logo.png' },
  // Stablecoins
  { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', name: 'USD Coin', decimals: 6, logo: 'https://assets.coingecko.com/coins/images/6319/small/usdc.png' },
  { address: '0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA', symbol: 'USDbC', name: 'USD Base Coin', decimals: 6, logo: 'https://assets.coingecko.com/coins/images/6319/small/usdc.png' },
  { address: '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', symbol: 'DAI', name: 'Dai', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/9956/small/dai-multi-collateral-mcd.png' },
  // Wrapped ETH
  { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', name: 'Wrapped ETH', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/2518/small/weth.png' },
  // Popular Base Memecoins
  { address: '0x532f27101965dd16442E59d40670FaF5eBB142E4', symbol: 'BRETT', name: 'Brett', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/35529/small/brett.png' },
  { address: '0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed', symbol: 'DEGEN', name: 'Degen', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/34515/small/degen.png' },
  { address: '0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4', symbol: 'TOSHI', name: 'Toshi', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/31126/small/toshi.png' },
  { address: '0x0578d8A44db98B23BF096A382e016e29a5Ce0ffe', symbol: 'HIGHER', name: 'Higher', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/36084/small/higher.png' },
  // DeFi Tokens
  { address: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', symbol: 'AERO', name: 'Aerodrome', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/31745/small/aero.png' },
  { address: '0xA88594D404727625A9437C3f886C7643872296AE', symbol: 'WELL', name: 'Moonwell', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/26132/small/well.png' },
  // Liquid Staking
  { address: '0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22', symbol: 'cbETH', name: 'Coinbase ETH', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/27008/small/cbeth.png' },
  { address: '0xB6fe221Fe9EeF5aBa221c348bA20A1Bf5e73624c', symbol: 'rETH', name: 'Rocket Pool ETH', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/20764/small/reth.png' },
]

// Ethereum mainnet tokens to scan (for cross-chain)
const ETH_MAINNET_TOKENS = [
  { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', name: 'USD Coin', decimals: 6, logo: 'https://assets.coingecko.com/coins/images/6319/small/usdc.png' },
  { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', symbol: 'USDT', name: 'Tether', decimals: 6, logo: 'https://assets.coingecko.com/coins/images/325/small/tether.png' },
  { address: '0x6B175474E89094C44Da98b954EesdfghE6EB40', symbol: 'DAI', name: 'Dai', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/9956/small/dai-multi-collateral-mcd.png' },
  { address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', symbol: 'WETH', name: 'Wrapped ETH', decimals: 18, logo: 'https://assets.coingecko.com/coins/images/2518/small/weth.png' },
]

// RPC endpoints with fallbacks
const BASE_RPC_ENDPOINTS = [
  'https://base.drpc.org', // DRPC - no rate limits for basic calls
  'https://1rpc.io/base', // 1RPC - privacy-focused
  'https://mainnet.base.org', // Official Base RPC (rate limited)
]

// Helper to make RPC call with fallback
async function rpcCall(method: string, params: any[]): Promise<any> {
  for (const endpoint of BASE_RPC_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params,
        }),
      })
      
      if (response.ok) {
        const data = await response.json()
        if (!data.error) {
          return data
        }
      }
    } catch {
      continue // Try next endpoint
    }
  }
  return null
}

// Batch multiple balanceOf calls in sequence with small delays
async function batchGetBalances(
  address: string, 
  tokens: typeof BASE_TOKENS,
  prices: Record<string, number>
): Promise<any[]> {
  const results: any[] = []
  const BATCH_SIZE = 3 // Only 3 concurrent calls
  const DELAY_MS = 100 // Small delay between batches
  
  for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
    const batch = tokens.slice(i, i + BATCH_SIZE)
    
    const batchResults = await Promise.all(
      batch.map(async (token) => {
        try {
          const balanceOfData = `0x70a08231000000000000000000000000${address.slice(2).toLowerCase()}`
          const data = await rpcCall("eth_call", [{ to: token.address, data: balanceOfData }, "latest"])
          
          if (data?.result) {
            const rawBalance = parseInt(data.result || "0", 16)
            const balance = rawBalance / (10 ** token.decimals)
            
            if (balance > 0) {
              const price = prices[token.symbol] || 0.001
              return {
                ...token,
                balance: balance.toString(),
                balanceUSD: balance * price,
                price,
                chain: "base",
              }
            }
          }
          return null
        } catch {
          return null
        }
      })
    )
    
    results.push(...batchResults.filter(Boolean))
    
    // Small delay between batches to avoid rate limits
    if (i + BATCH_SIZE < tokens.length) {
      await new Promise(resolve => setTimeout(resolve, DELAY_MS))
    }
  }
  
  return results
}

// Fetch price from DexScreener for a specific token
async function fetchDexScreenerPrice(address: string): Promise<number | null> {
  try {
    const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${address}`)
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

// Fetch prices from DexScreener for all tokens
async function fetchPrices(): Promise<Record<string, number>> {
  const prices: Record<string, number> = {
    'USDC': 1.0,
    'USDT': 1.0,
    'DAI': 1.0,
    'USDbC': 1.0,
  }
  
  try {
    // Fetch ETH price from DexScreener (WETH pair on Base)
    const ethPrice = await fetchDexScreenerPrice('0x4200000000000000000000000000000000000006')
    if (ethPrice) {
      prices['ETH'] = ethPrice
      prices['WETH'] = ethPrice
      prices['cbETH'] = ethPrice * 1.02 // cbETH typically trades at slight premium
      prices['rETH'] = ethPrice * 1.03 // rETH typically trades at slight premium
    } else {
      prices['ETH'] = 2000
      prices['WETH'] = 2000
    }
    
    // Fetch prices for all Base tokens in parallel (batch of 5 to avoid rate limits)
    const tokenAddresses = BASE_TOKENS.map(t => t.address)
    const batchSize = 5
    
    for (let i = 0; i < tokenAddresses.length; i += batchSize) {
      const batch = tokenAddresses.slice(i, i + batchSize)
      const batchPrices = await Promise.all(
        batch.map(addr => fetchDexScreenerPrice(addr))
      )
      
      batch.forEach((addr, idx) => {
        const token = BASE_TOKENS.find(t => t.address.toLowerCase() === addr.toLowerCase())
        if (token && batchPrices[idx]) {
          prices[token.symbol] = batchPrices[idx]!
        }
      })
    }
    
    console.log('[v0] Fetched prices:', prices)
    return prices
  } catch (error) {
    console.error('[v0] Price fetch error:', error)
    return prices
  }
}

// Use Alchemy or Moralis for token balances
export async function GET(req: NextRequest) {
  try {
    const address = req.nextUrl.searchParams.get("address")

    if (!address) {
      return NextResponse.json({ error: "Address required" }, { status: 400 })
    }

    const alchemyKey = process.env.ALCHEMY_API_KEY
    const moralisKey = process.env.MORALIS_API_KEY
    
    // Use Base public RPC as fallback
    const baseRpcUrl = "https://mainnet.base.org"

    let tokens: any[] = []
    
    // Fetch live prices
    const prices = await fetchPrices()

    // Try Alchemy first (only if we have a real key, not "demo")
    if (alchemyKey && alchemyKey !== "demo" && alchemyKey.length > 10) {
      try {
        const response = await fetch(
          `https://base-mainnet.g.alchemy.com/v2/${alchemyKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "alchemy_getTokenBalances",
              params: [address, "erc20"],
            }),
          }
        )

        const data = await response.json()
        
        if (data.result?.tokenBalances) {
          // Get token metadata for each token
          const tokensWithMetadata = await Promise.all(
            data.result.tokenBalances
              .filter((t: any) => t.tokenBalance !== "0x0" && t.tokenBalance !== "0x0000000000000000000000000000000000000000000000000000000000000000")
              .slice(0, 50) // Limit to 50 tokens
              .map(async (t: any) => {
                try {
                  const metaResponse = await fetch(
                    `https://base-mainnet.g.alchemy.com/v2/${alchemyKey}`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        jsonrpc: "2.0",
                        id: 1,
                        method: "alchemy_getTokenMetadata",
                        params: [t.contractAddress],
                      }),
                    }
                  )
                  const meta = await metaResponse.json()
                  
                  const decimals = meta.result?.decimals || 18
                  const balance = parseInt(t.tokenBalance, 16) / 10 ** decimals
                  const symbol = meta.result?.symbol || "???"
                  
                  // Use live price if available, otherwise estimate
                  const price = prices[symbol] || 0.001

                  return {
                    address: t.contractAddress,
                    symbol,
                    name: meta.result?.name || "Unknown",
                    decimals,
                    balance: balance.toString(),
                    balanceUSD: balance * price,
                    logo: meta.result?.logo || null,
                    price,
                  }
                } catch {
                  return null
                }
              })
          )

          tokens = tokensWithMetadata.filter(Boolean)
        }
      } catch (alchemyError) {
        console.error("Alchemy error:", alchemyError)
      }
    }

    // Fallback to Moralis if Alchemy failed
    if (tokens.length === 0 && moralisKey) {
      try {
        const response = await fetch(
          `https://deep-index.moralis.io/api/v2.2/${address}/erc20?chain=base`,
          {
            headers: {
              "X-API-Key": moralisKey,
              "Accept": "application/json",
            },
          }
        )

        const data = await response.json()
        
        tokens = data
          .filter((t: any) => parseFloat(t.balance) > 0)
          .map((t: any) => ({
            address: t.token_address,
            symbol: t.symbol,
            name: t.name,
            decimals: t.decimals,
            balance: (parseFloat(t.balance) / 10 ** t.decimals).toString(),
            balanceUSD: t.usd_value || (parseFloat(t.balance) / 10 ** t.decimals) * 0.01,
            logo: t.logo || t.thumbnail || null,
          }))
      } catch (moralisError) {
        console.error("Moralis error:", moralisError)
      }
    }

    // If both failed, try Base public RPC for all known tokens (with rate limit protection)
    if (tokens.length === 0) {
      try {
        // Fetch ETH balance via public RPC with fallback
        const ethData = await rpcCall("eth_getBalance", [address, "latest"])
        const ethBalance = parseInt(ethData?.result || "0", 16) / 1e18
        
        if (ethBalance > 0) {
          tokens.push({
            address: "0x0000000000000000000000000000000000000000",
            symbol: "ETH",
            name: "Ethereum",
            decimals: 18,
            balance: ethBalance.toString(),
            balanceUSD: ethBalance * (prices['ETH'] || 2000),
            logo: "https://assets.coingecko.com/coins/images/279/small/ethereum.png",
            price: prices['ETH'] || 2000,
            chain: "base",
          })
        }

        // Fetch balances using batched approach to avoid rate limits
        const baseTokenResults = await batchGetBalances(address, BASE_TOKENS, prices)
        tokens.push(...baseTokenResults)
      } catch (rpcErr) {
        console.error("Base RPC fallback error:", rpcErr)
      }
    }
    
    // Cross-chain support disabled for now - Ethereum RPC endpoints are rate limited/blocked
    // TODO: Re-enable when we have a reliable Ethereum RPC provider
    const includeCrossChain = req.nextUrl.searchParams.get("crossChain") === "true"
    if (includeCrossChain) {
      console.log("[v0] Cross-chain requested but disabled - Ethereum RPC endpoints unavailable")
    }
    
    // If still no tokens, return with helpful message
    if (tokens.length === 0) {
      return NextResponse.json({
        tokens: [],
        message: "No tokens found or unable to fetch. Try again later.",
      })
    }

    return NextResponse.json({ tokens })

  } catch (error) {
    console.error("Tokens API error:", error)
    return NextResponse.json(
      { error: "Failed to fetch tokens" },
      { status: 500 }
    )
  }
}
