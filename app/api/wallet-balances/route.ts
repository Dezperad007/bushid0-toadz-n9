import { type NextRequest, NextResponse } from "next/server"
import { ethers } from "ethers"

// Enhanced token addresses and variations for comprehensive detection
const TOBY_TOKEN_ADDRESS = "0xb8D98a102b0079B69FFbc760C8d857A31653e56e"
const TABOSHI_TOKEN_ADDRESSES = [
  "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f", // Primary TABOSHI address
  "0x3A1A33CF4553DB61F0DB2C1E1721CD480B02789F", // Uppercase version
  "0x3a1a33cf4553db61f0db2c1e1721cd480b02789F", // Mixed case
]
const PATIENCE_TOKEN_ADDRESS = "0x6D96f18F00B815B2109A3766E79F6A7aD7785624"

// Enhanced RPC configuration with multiple endpoints - ordered by reliability
const RPC_ENDPOINTS = [
  // 1. Alchemy - most reliable, prioritize if available
  process.env.ALCHEMY_API_KEY ? `https://base-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}` : null,
  // 2. Public Base RPC endpoints - free and reliable
  "https://mainnet.base.org",
  "https://base.llamarpc.com",
  "https://1rpc.io/base",
  "https://base-rpc.publicnode.com",
  // 3. Coinbase endpoints last (can have issues in some environments)
  process.env.COINBASE_API_KEY
    ? process.env.COINBASE_RPC_URL || `https://api.developer.coinbase.com/rpc/v1/base/${process.env.COINBASE_API_KEY}`
    : null,
].filter(Boolean) as string[]

interface TokenBalance {
  symbol: string
  name: string
  balance: string
  decimals: number
  contractAddress: string
  hasBalance: boolean
  source: "rpc" | "basescan" | "coinbase"
}

interface WalletBalanceResponse {
  success: boolean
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
  error?: string
}

// Enhanced RPC call with multiple endpoint fallback
async function makeRPCCall(method: string, params: any[] = []): Promise<any> {
  const errors: string[] = []

  for (const endpoint of RPC_ENDPOINTS) {
    try {
      console.log(`🔗 Trying RPC endpoint: ${endpoint?.slice(0, 50)}...`)

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "User-Agent": "ToadTracker/1.0",
      }

      // Add authorization for Coinbase API
      if (endpoint?.includes("coinbase") && process.env.COINBASE_API_KEY) {
        headers.Authorization = `Bearer ${process.env.COINBASE_API_KEY}`
      }

      const response = await fetch(endpoint!, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params,
        }),
        signal: AbortSignal.timeout(8000), // 8 second timeout
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`)
      }

      const data = await response.json()
      if (data.error) {
        throw new Error(`RPC error: ${data.error.message}`)
      }

      console.log(`✅ RPC call successful via ${endpoint?.slice(0, 50)}...`)
      return data.result
    } catch (error) {
      const errorMsg = `${endpoint?.slice(0, 30)}...: ${error instanceof Error ? error.message : "Unknown error"}`
      errors.push(errorMsg)
      console.log(`❌ RPC endpoint failed: ${errorMsg}`)
      continue
    }
  }

  throw new Error(`All RPC endpoints failed: ${errors.join("; ")}`)
}

// Enhanced token balance fetching with better error handling
async function getTokenBalance(userAddress: string, tokenAddress: string): Promise<TokenBalance | null> {
  try {
    console.log(`🔍 Checking balance for token: ${tokenAddress}`)

    // ERC20 function signatures
    const balanceOfData = "0x70a08231" + userAddress.slice(2).padStart(64, "0")
    const decimalsData = "0x313ce567"
    const symbolData = "0x95d89b41"
    const nameData = "0x06fdde03"

    // Make parallel calls with timeout
    const [balanceResult, decimalsResult, symbolResult, nameResult] = await Promise.allSettled([
      makeRPCCall("eth_call", [{ to: tokenAddress, data: balanceOfData }, "latest"]),
      makeRPCCall("eth_call", [{ to: tokenAddress, data: decimalsData }, "latest"]),
      makeRPCCall("eth_call", [{ to: tokenAddress, data: symbolData }, "latest"]),
      makeRPCCall("eth_call", [{ to: tokenAddress, data: nameData }, "latest"]),
    ])

    // Process results
    const balance = balanceResult.status === "fulfilled" ? balanceResult.value : "0x0"
    const decimals = decimalsResult.status === "fulfilled" ? decimalsResult.value : "0x12" // 18 decimals default
    const symbol = symbolResult.status === "fulfilled" ? symbolResult.value : "0x"
    const name = nameResult.status === "fulfilled" ? nameResult.value : "0x"

    const decimalsNum = Number.parseInt(decimals, 16) || 18
    const balanceFormatted = ethers.formatUnits(balance, decimalsNum)

    // Decode symbol and name with better error handling
    const symbolDecoded = decodeHexString(symbol) || getDefaultSymbol(tokenAddress)
    const nameDecoded = decodeHexString(name) || getDefaultName(tokenAddress)

    const tokenBalance: TokenBalance = {
      symbol: symbolDecoded,
      name: nameDecoded,
      balance: balanceFormatted,
      decimals: decimalsNum,
      contractAddress: tokenAddress,
      hasBalance: Number.parseFloat(balanceFormatted) > 0,
      source: "rpc",
    }

    console.log(
      `✅ Token ${symbolDecoded}: ${balanceFormatted} (${tokenBalance.hasBalance ? "HAS BALANCE" : "NO BALANCE"})`,
    )
    return tokenBalance
  } catch (error) {
    console.error(`❌ Failed to get token balance for ${tokenAddress}:`, error)
    return null
  }
}

// Improved hex string decoding
function decodeHexString(hex: string): string {
  try {
    if (!hex || hex === "0x" || hex.length < 4) return ""

    // Remove 0x prefix
    const cleanHex = hex.slice(2)

    // For dynamic strings, the first 32 bytes are the offset, next 32 bytes are the length
    let dataHex = cleanHex
    if (cleanHex.length > 128) {
      // Skip offset (32 bytes) and length (32 bytes) for dynamic strings
      dataHex = cleanHex.slice(128)
    } else if (cleanHex.length > 64) {
      // Skip offset for shorter dynamic strings
      dataHex = cleanHex.slice(64)
    }

    let result = ""
    for (let i = 0; i < dataHex.length; i += 2) {
      const charCode = Number.parseInt(dataHex.substr(i, 2), 16)
      if (charCode !== 0 && charCode >= 32 && charCode <= 126) {
        result += String.fromCharCode(charCode)
      }
    }

    return result.trim()
  } catch (error) {
    console.error("Hex decode error:", error)
    return ""
  }
}

function getDefaultSymbol(tokenAddress: string): string {
  const addr = tokenAddress.toLowerCase()
  if (addr === TOBY_TOKEN_ADDRESS.toLowerCase()) return "TOBY"
  if (TABOSHI_TOKEN_ADDRESSES.some((ta) => ta.toLowerCase() === addr)) return "TABOSHI"
  if (addr === PATIENCE_TOKEN_ADDRESS.toLowerCase()) return "#patience"
  return "UNKNOWN"
}

function getDefaultName(tokenAddress: string): string {
  const addr = tokenAddress.toLowerCase()
  if (addr === TOBY_TOKEN_ADDRESS.toLowerCase()) return "TOBY Token"
  if (TABOSHI_TOKEN_ADDRESSES.some((ta) => ta.toLowerCase() === addr)) return "TABOSHI Token"
  if (addr === PATIENCE_TOKEN_ADDRESS.toLowerCase()) return "#patience Token"
  return "Unknown Token"
}

// Enhanced BaseScan token discovery
async function discoverTokensViaBaseScan(userAddress: string): Promise<TokenBalance[]> {
  try {
    const basescanKey = process.env.BASESCAN_API_KEY
    if (!basescanKey) {
      console.log("⚠️ No BaseScan API key available")
      return []
    }

    console.log(`🔍 Discovering tokens via BaseScan for: ${userAddress}`)

    const response = await fetch(
      `https://api.basescan.org/api?module=account&action=tokentx&address=${userAddress}&page=1&offset=100&sort=desc&apikey=${basescanKey}`,
      { signal: AbortSignal.timeout(10000) },
    )

    if (!response.ok) {
      throw new Error(`BaseScan HTTP ${response.status}`)
    }

    const data = await response.json()
    if (data.status !== "1" || !data.result) {
      console.log("⚠️ No token transactions found via BaseScan")
      return []
    }

    // Find unique token contracts
    const uniqueTokens = new Map<string, any>()

    for (const tx of data.result) {
      if (tx.contractAddress && tx.tokenSymbol) {
        const addr = tx.contractAddress.toLowerCase()
        if (!uniqueTokens.has(addr)) {
          uniqueTokens.set(addr, {
            contractAddress: tx.contractAddress,
            symbol: tx.tokenSymbol,
            name: tx.tokenName || tx.tokenSymbol,
            decimals: Number.parseInt(tx.tokenDecimal) || 18,
          })
        }
      }
    }

    console.log(`📊 Found ${uniqueTokens.size} unique tokens via BaseScan`)

    // Get current balances for discovered tokens
    const tokenBalances: TokenBalance[] = []

    for (const [addr, tokenInfo] of uniqueTokens) {
      try {
        const balance = await getTokenBalance(userAddress, tokenInfo.contractAddress)
        if (balance) {
          tokenBalances.push(balance)
        }
      } catch (error) {
        console.log(`⚠️ Failed to get balance for ${tokenInfo.symbol}: ${error}`)
      }
    }

    return tokenBalances
  } catch (error) {
    console.error("BaseScan token discovery error:", error)
    return []
  }
}

// Comprehensive token scanning
async function scanAllUserTokens(userAddress: string): Promise<{
  toby: TokenBalance | null
  taboshi: TokenBalance | null
  patience: TokenBalance | null
  allTokens: TokenBalance[]
}> {
  console.log(`🔍 Starting comprehensive token scan for: ${userAddress}`)

  try {
    // Method 1: Direct contract calls for known tokens
    console.log("📊 Method 1: Direct contract calls...")
    const directTokenPromises = [
      getTokenBalance(userAddress, TOBY_TOKEN_ADDRESS),
      getTokenBalance(userAddress, PATIENCE_TOKEN_ADDRESS),
      ...TABOSHI_TOKEN_ADDRESSES.map((addr) => getTokenBalance(userAddress, addr)),
    ]

    const directResults = await Promise.allSettled(directTokenPromises)
    const directTokens = directResults
      .filter((result) => result.status === "fulfilled" && result.value !== null)
      .map((result) => (result as PromiseFulfilledResult<TokenBalance>).value)

    console.log(`📊 Direct scan found ${directTokens.length} tokens`)

    // Method 2: BaseScan token discovery
    console.log("📊 Method 2: BaseScan discovery...")
    const baseScanTokens = await discoverTokensViaBaseScan(userAddress)
    console.log(`📊 BaseScan found ${baseScanTokens.length} tokens`)

    // Combine all tokens
    const allTokens = [...directTokens, ...baseScanTokens]
    const uniqueTokens = new Map<string, TokenBalance>()

    // Deduplicate by contract address
    for (const token of allTokens) {
      const addr = token.contractAddress.toLowerCase()
      if (!uniqueTokens.has(addr) || token.hasBalance) {
        uniqueTokens.set(addr, token)
      }
    }

    const finalTokens = Array.from(uniqueTokens.values())
    const tokensWithBalance = finalTokens.filter((t) => t.hasBalance)
    const taboshiCandidates = finalTokens.filter(
      (t) =>
        t.symbol.toLowerCase().includes("taboshi") ||
        t.name.toLowerCase().includes("taboshi") ||
        TABOSHI_TOKEN_ADDRESSES.some((addr) => addr.toLowerCase() === t.contractAddress.toLowerCase()),
    )
    const patienceCandidates = finalTokens.filter(
      (t) =>
        t.symbol.toLowerCase().includes("patience") ||
        t.name.toLowerCase().includes("patience") ||
        t.contractAddress.toLowerCase() === PATIENCE_TOKEN_ADDRESS.toLowerCase(),
    )

    console.log(`📊 Token scan results:`)
    console.log(`  - Total tokens found: ${finalTokens.length}`)
    console.log(`  - From BaseScan: ${baseScanTokens.length}`)
    console.log(`  - From RPC: ${directTokens.length}`)
    console.log(`  - With balance: ${tokensWithBalance.length}`)
    console.log(`  - TABOSHI candidates: ${taboshiCandidates.length}`)
    console.log(`  - #patience candidates: ${patienceCandidates.length}`)

    if (tokensWithBalance.length > 0) {
      console.log(`💰 Found tokens with balance:`)
      for (const token of tokensWithBalance) {
        console.log(
          `  - ${token.balance} ${token.symbol} (${token.name}) [${token.source}] at ${token.contractAddress}`,
        )
      }
    }

    if (taboshiCandidates.length > 0) {
      console.log(`🍃 TABOSHI candidates:`)
      for (const token of taboshiCandidates) {
        console.log(
          `  - ${token.balance} ${token.symbol} (${token.name}) [${token.source}] at ${token.contractAddress}`,
        )
      }
    } else {
      console.log(`⚠️ No TABOSHI candidates found`)
    }

    if (patienceCandidates.length > 0) {
      console.log(`🔺 #patience candidates:`)
      for (const token of patienceCandidates) {
        console.log(
          `  - ${token.balance} ${token.symbol} (${token.name}) [${token.source}] at ${token.contractAddress}`,
        )
      }
    } else {
      console.log(`⚠️ No #patience candidates found`)
    }

    // Find TOBY, TABOSHI, and #patience
    const toby =
      finalTokens.find(
        (t) =>
          t.contractAddress.toLowerCase() === TOBY_TOKEN_ADDRESS.toLowerCase() || t.symbol.toLowerCase() === "toby",
      ) || null

    const taboshi = taboshiCandidates.find((t) => t.hasBalance) || taboshiCandidates[0] || null

    const patience = patienceCandidates.find((t) => t.hasBalance) || patienceCandidates[0] || null

    return {
      toby,
      taboshi,
      patience,
      allTokens: finalTokens,
    }
  } catch (error) {
    console.error("Comprehensive token scan error:", error)
    return {
      toby: null,
      taboshi: null,
      patience: null,
      allTokens: [],
    }
  }
}

export async function POST(request: NextRequest): Promise<NextResponse<WalletBalanceResponse>> {
  try {
    const { userAddress, forceRefresh } = await request.json()

    console.log(`🔄 Fetching server balances for: ${userAddress}`)

    if (!userAddress || !ethers.isAddress(userAddress)) {
      throw new Error("Invalid user address")
    }

    // Scan all tokens
    const { toby, taboshi, patience, allTokens } = await scanAllUserTokens(userAddress)

    const response: WalletBalanceResponse = {
      success: true,
      tobyBalance: toby?.balance || "0",
      taboshiBalance: taboshi?.balance || "0",
      patienceBalance: patience?.balance || "0",
      tobySymbol: toby?.symbol || "TOBY",
      taboshiSymbol: taboshi?.symbol || "TABOSHI",
      patienceSymbol: patience?.symbol || "#patience",
      userAddress,
      source: "enhanced-multi-method",
      lastUpdated: new Date(),
      tokensFound: allTokens.length,
      taboshiCandidates: allTokens.filter(
        (t) => t.symbol.toLowerCase().includes("taboshi") || t.name.toLowerCase().includes("taboshi"),
      ).length,
      patienceCandidates: allTokens.filter(
        (t) => t.symbol.toLowerCase().includes("patience") || t.name.toLowerCase().includes("patience"),
      ).length,
    }

    console.log(
      `✅ Balances updated: TOBY=${response.tobyBalance} ${response.tobySymbol}, TABOSHI=${response.taboshiBalance} ${response.taboshiSymbol}, #patience=${response.patienceBalance} ${response.patienceSymbol}`,
    )

    return NextResponse.json(response)
  } catch (error) {
    console.error("💥 Wallet balances API error:", error)

    return NextResponse.json({
      success: false,
      tobyBalance: "0",
      taboshiBalance: "0",
      patienceBalance: "0",
      tobySymbol: "TOBY",
      taboshiSymbol: "TABOSHI",
      patienceSymbol: "#patience",
      userAddress: "",
      source: "error-fallback",
      lastUpdated: new Date(),
      tokensFound: 0,
      taboshiCandidates: 0,
      patienceCandidates: 0,
      error: error instanceof Error ? error.message : "Unknown error",
    })
  }
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    message: "POST method required with userAddress",
    endpoints: RPC_ENDPOINTS.length,
    timestamp: new Date().toISOString(),
  })
}
