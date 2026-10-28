import { type NextRequest, NextResponse } from "next/server"

// Token contract addresses on Base
const TOBY_CONTRACT = "0xb8D98a102b0079B69FFbc760C8d857A31653e56e"
const TABOSHI_CONTRACT = "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f"
const PATIENCE_CONTRACT = "0x6D96f18F00B815B2109A3766E79F6A7aD7785624"

// RPC endpoints in order of preference
function getRpcEndpoints(): string[] {
  const endpoints: string[] = []
  
  // 1. Alchemy (most reliable)
  const alchemyKey = process.env.ALCHEMY_API_KEY
  if (alchemyKey) {
    endpoints.push(`https://base-mainnet.g.alchemy.com/v2/${alchemyKey}`)
  }
  
  // 2. Coinbase Developer Platform
  const coinbaseKey = process.env.COINBASE_API_KEY
  if (coinbaseKey) {
    endpoints.push(process.env.COINBASE_RPC_URL || `https://api.developer.coinbase.com/rpc/v1/base/${coinbaseKey}`)
  }
  
  // 3. Public Base RPC (free, rate limited)
  endpoints.push("https://mainnet.base.org")
  
  // 4. Backup public endpoints
  endpoints.push("https://base.llamarpc.com")
  endpoints.push("https://1rpc.io/base")
  
  return endpoints
}

interface TokenBalance {
  balance: string
  symbol: string
  name: string
  decimals: number
  contractAddress: string
}

interface CoinbaseBalanceResponse {
  success: boolean
  ethBalance: string
  tobyBalance: TokenBalance | null
  taboshiBalance: TokenBalance | null
  patienceBalance: TokenBalance | null
  userAddress: string
  source: string
  lastUpdated: Date
  error?: string
}

export async function POST(request: NextRequest): Promise<NextResponse<CoinbaseBalanceResponse>> {
  try {
    const { userAddress } = await request.json()

    console.log(`🔵 Fetching balances for: ${userAddress}`)

    if (!userAddress) {
      throw new Error("User address is required")
    }

    const rpcEndpoints = getRpcEndpoints()
    let workingEndpoint = ""
    let ethBalance = "0"

    // Try each endpoint until one works
    for (const endpoint of rpcEndpoints) {
      try {
        console.log(`🔄 Trying RPC endpoint: ${endpoint.substring(0, 50)}...`)
        
        const ethBalanceResponse = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "eth_getBalance",
            params: [userAddress, "latest"],
          }),
        })

        if (ethBalanceResponse.ok) {
          const ethData = await ethBalanceResponse.json()
          if (ethData.result && !ethData.error) {
            const ethBalanceWei = BigInt(ethData.result)
            ethBalance = (Number(ethBalanceWei) / 1e18).toString()
            workingEndpoint = endpoint
            console.log(`✅ RPC endpoint working: ${endpoint.substring(0, 50)}...`)
            break
          }
        }
      } catch (error) {
        console.log(`⚠️ RPC endpoint failed: ${endpoint.substring(0, 50)}...`)
        continue
      }
    }

    if (!workingEndpoint) {
      console.error("❌ All RPC endpoints failed")
      throw new Error("All RPC endpoints failed")
    }

    // Get token balances using the working endpoint
    const [tobyBalance, taboshiBalance, patienceBalance] = await Promise.all([
      getTokenBalance(workingEndpoint, userAddress, TOBY_CONTRACT, "TOBY"),
      getTokenBalance(workingEndpoint, userAddress, TABOSHI_CONTRACT, "TABOSHI"),
      getTokenBalance(workingEndpoint, userAddress, PATIENCE_CONTRACT, "#patience"),
    ])

    // Determine source name for logging
    let sourceName = "unknown"
    if (workingEndpoint.includes("alchemy")) sourceName = "alchemy"
    else if (workingEndpoint.includes("coinbase")) sourceName = "coinbase-developer-platform"
    else if (workingEndpoint.includes("base.org")) sourceName = "base-rpc"
    else if (workingEndpoint.includes("llamarpc")) sourceName = "llamarpc"
    else if (workingEndpoint.includes("1rpc")) sourceName = "1rpc"

    const response: CoinbaseBalanceResponse = {
      success: true,
      ethBalance,
      tobyBalance,
      taboshiBalance,
      patienceBalance,
      userAddress,
      source: sourceName,
      lastUpdated: new Date(),
    }

    console.log(`✅ Balances fetched:`, {
      eth: ethBalance,
      toby: tobyBalance?.balance || "0",
      taboshi: taboshiBalance?.balance || "0",
      patience: patienceBalance?.balance || "0",
      source: sourceName,
    })

    return NextResponse.json(response)
  } catch (error) {
    console.error("💥 Balances API error:", error)

    return NextResponse.json({
      success: false,
      ethBalance: "0",
      tobyBalance: null,
      taboshiBalance: null,
      patienceBalance: null,
      userAddress: "",
      source: "error-fallback",
      lastUpdated: new Date(),
      error: error instanceof Error ? error.message : "Unknown error",
    })
  }
}

async function getTokenBalance(
  rpcEndpoint: string,
  userAddress: string,
  tokenAddress: string,
  tokenSymbol: string,
): Promise<TokenBalance | null> {
  try {
    // ERC20 balanceOf function call
    const balanceData = "0x70a08231" + userAddress.slice(2).padStart(64, "0")

    const response = await fetch(rpcEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_call",
        params: [
          {
            to: tokenAddress,
            data: balanceData,
          },
          "latest",
        ],
      }),
    })

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    const data = await response.json()

    if (data.error) {
      throw new Error(data.error.message)
    }

    // Convert hex balance to decimal
    const balanceHex = data.result || "0x0"
    const balanceWei = BigInt(balanceHex)
    const balance = (Number(balanceWei) / 1e18).toString()

    return {
      balance,
      symbol: tokenSymbol,
      name: `${tokenSymbol} Token`,
      decimals: 18,
      contractAddress: tokenAddress,
    }
  } catch (error) {
    console.error(`Failed to get ${tokenSymbol} balance:`, error)
    return null
  }
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    message: "POST method required with userAddress",
    timestamp: new Date().toISOString(),
  })
}
