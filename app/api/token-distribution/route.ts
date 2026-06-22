import { type NextRequest, NextResponse } from "next/server"
import { ethers } from "ethers"
import { isWalletBlocked } from "@/lib/wallet-blocklist"
import { appendBuilderAttribution, BUILDER_CODE } from "@/lib/builder-code"

const BASE_RPCS = ["https://mainnet.base.org", "https://base.llamarpc.com", "https://1rpc.io/base"]

// Raw JSON-RPC call with fallback RPCs (avoids ethers JsonRpcProvider "getAll" bug + rate limits)
async function rpcCall(method: string, params: any[]): Promise<any> {
  for (const rpcUrl of BASE_RPCS) {
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      })
      const json = await res.json()
      if (json.error) continue
      return json.result
    } catch { continue }
  }
  throw new Error("All RPCs failed")
}

const TOKENS = {
  TOBY: {
    address: "0xb8d98a102b0079b69ffbc760c8d857a31653e56e",
    decimals: 18,
    symbol: "TOBY",
    name: "$toby",
  },
  TABOSHI: {
    address: "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f",
    decimals: 18,
    symbol: "TABOSHI",
    name: "$taboshi",
  },
  PATIENCE: {
    address: "0x6d96f18f00b815b2109a3766e79f6a7ad7785624",
    decimals: 18,
    symbol: "PATIENCE",
    name: "$patience",
  },
  BUSHID0TOADZ7: {
    address: "0x28736234cb2d7b305ce07157f6bc07daca08f3b7",
    decimals: 18,
    symbol: "BUSHID0TOADZ7",
    name: "$bushid0toadz7",
  },
}

// Token distribution configuration
const DISTRIBUTION_CONFIG = {
  distributionWalletPrivateKey: process.env.DISTRIBUTION_WALLET_PRIVATE_KEY,
  distributionWalletAddress: process.env.DISTRIBUTION_WALLET_ADDRESS,

  // Base network RPC
  rpcUrl: "https://mainnet.base.org",
  chainId: 8453,

  // Gas settings
  gasLimit: 100000,
  maxFeePerGas: ethers.parseUnits("2", "gwei"),
  maxPriorityFeePerGas: ethers.parseUnits("1", "gwei"),
}

// ERC20 ABI for token transfers
const ERC20_ABI = [
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
]

interface TokenDistributionRequest {
  recipientAddress: string
  tokenAmount: number
  userFid: number
  claimId: string
  tokenSymbol?: string // Added optional token selection
}

interface TokenDistributionResponse {
  success: boolean
  transactionHash?: string
  error?: string
  tokenAmount: number
  recipientAddress: string
  gasUsed?: string
  blockNumber?: number
  tokenSymbol?: string
  tokenName?: string
}

// ============================================================================
// SECURITY: This endpoint is for INTERNAL USE ONLY.
// External requests MUST use /api/auth/claim which has proper security checks.
// ============================================================================

// Internal secret for server-to-server calls (must match the one in /api/auth/claim)
const INTERNAL_DISTRIBUTION_SECRET = process.env.DISTRIBUTION_WALLET_PRIVATE_KEY?.slice(-16) || "internal-only"

export async function POST(request: NextRequest): Promise<NextResponse<TokenDistributionResponse>> {
  try {
    // SECURITY: Verify internal auth header
    const internalAuth = request.headers.get("X-Internal-Auth")
    if (internalAuth !== INTERNAL_DISTRIBUTION_SECRET) {
      console.error("[SECURITY] Unauthorized attempt to call /api/token-distribution directly")
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized. Use /api/auth/claim for token claims.",
          tokenAmount: 0,
          recipientAddress: "",
        },
        { status: 403 },
      )
    }

    const rawBody = await request.text()
    console.log("[v0] Token distribution raw request body:", rawBody)

    let body: TokenDistributionRequest
    try {
      body = JSON.parse(rawBody)
    } catch (parseError) {
      console.error("[v0] Failed to parse request body:", parseError)
      return NextResponse.json(
        {
          success: false,
          error: "Invalid JSON in request body",
          tokenAmount: 0,
          recipientAddress: "",
        },
        { status: 400 },
      )
    }

    const { recipientAddress, tokenAmount, userFid, claimId, tokenSymbol } = body

    console.log(`[v0] Token distribution request parsed:`, {
      recipientAddress,
      tokenAmount,
      userFid,
      claimId,
      tokenSymbol,
      tokenAmountType: typeof tokenAmount,
    })

    if (typeof tokenAmount !== "number" || isNaN(tokenAmount) || !isFinite(tokenAmount)) {
      console.error("[v0] Invalid token amount:", tokenAmount)
      return NextResponse.json(
        {
          success: false,
          error: `Invalid token amount: ${tokenAmount} (type: ${typeof tokenAmount})`,
          tokenAmount: 0,
          recipientAddress: recipientAddress || "",
        },
        { status: 400 },
      )
    }

    const tokenKeys = Object.keys(TOKENS) as (keyof typeof TOKENS)[]
    const selectedTokenKey = tokenSymbol
      ? tokenKeys.find((k) => TOKENS[k].symbol === tokenSymbol) ||
        tokenKeys[Math.floor(Math.random() * tokenKeys.length)]
      : tokenKeys[Math.floor(Math.random() * tokenKeys.length)]

    const selectedToken = TOKENS[selectedTokenKey]

    console.log(`[v0] Selected token: ${selectedToken.symbol} at ${selectedToken.address}`)

    console.log(`[v0] Token distribution request:`, { recipientAddress, tokenAmount, userFid, claimId, tokenSymbol })

    // Check wallet blocklist
    if (isWalletBlocked(recipientAddress)) {
      console.log(`[v0] BLOCKED wallet in token-distribution: ${recipientAddress}`)
      return NextResponse.json(
        {
          success: false,
          error: "Recipient address is blocked",
          tokenAmount: 0,
          recipientAddress,
        },
        { status: 403 },
      )
    }

    // Validate inputs
    if (!recipientAddress) {
      return NextResponse.json(
        {
          success: false,
          error: "Recipient address is required",
          tokenAmount: 0,
          recipientAddress: "",
        },
        { status: 400 },
      )
    }

    if (!tokenAmount || tokenAmount <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Token amount must be greater than 0",
          tokenAmount: 0,
          recipientAddress: recipientAddress || "",
        },
        { status: 400 },
      )
    }

    // Validate Ethereum address
    if (!ethers.isAddress(recipientAddress)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid Ethereum address format",
          tokenAmount,
          recipientAddress,
        },
        { status: 400 },
      )
    }

    // Check if distribution wallet private key is configured
    if (!DISTRIBUTION_CONFIG.distributionWalletPrivateKey) {
      console.error("Distribution wallet private key not configured")
      return NextResponse.json({
        success: false,
        error: "INSUFFICIENT_ETH",
        tokenAmount,
        recipientAddress,
      })
    }

    // Use raw RPC calls (ethers JsonRpcProvider has "getAll" bug in Vercel serverless)
    const wallet = new ethers.Wallet(DISTRIBUTION_CONFIG.distributionWalletPrivateKey!)
    const walletAddress = wallet.address

    console.log(`Distribution wallet: ${walletAddress}`)
    console.log(`Selected token: ${selectedToken.name} (${selectedToken.symbol})`)

    // Check ETH balance
    const ethBalanceHex = await rpcCall("eth_getBalance", [walletAddress, "latest"])
    const ethBalance = BigInt(ethBalanceHex)
    const minRequiredETH = ethers.parseEther("0.00005")

    console.log(`ETH balance: ${ethers.formatEther(ethBalance)} ETH`)

    if (ethBalance < minRequiredETH) {
      console.error(`Insufficient ETH for gas. Balance: ${ethers.formatEther(ethBalance)}`)
      return NextResponse.json({
        success: false,
        error: "INSUFFICIENT_ETH",
        tokenAmount,
        recipientAddress,
      })
    }

    // ABI encoder for ERC20 calls
    const iface = new ethers.Interface(ERC20_ABI)

    // Check token balance
    const balanceOfData = iface.encodeFunctionData("balanceOf", [walletAddress])
    const distributionBalanceHex = await rpcCall("eth_call", [
      { to: selectedToken.address, data: balanceOfData }, "latest",
    ])
    const distributionBalance = BigInt(distributionBalanceHex)
    const tokenAmountWei = ethers.parseUnits(tokenAmount.toString(), selectedToken.decimals)

    console.log(`Token balance: ${ethers.formatUnits(distributionBalance, selectedToken.decimals)} ${selectedToken.symbol}`)
    console.log(`Requested: ${tokenAmount} ${selectedToken.symbol}`)

    if (distributionBalance < tokenAmountWei) {
      return NextResponse.json({
        success: false,
        error: `Insufficient ${selectedToken.symbol}. Available: ${ethers.formatUnits(distributionBalance, selectedToken.decimals)}`,
        tokenAmount,
        recipientAddress,
      })
    }

    // Get nonce and gas price
    const [nonceHex, gasPriceHex] = await Promise.all([
      rpcCall("eth_getTransactionCount", [walletAddress, "latest"]),
      rpcCall("eth_gasPrice", []),
    ])
    const nonce = Number(nonceHex)
    const gasPrice = BigInt(gasPriceHex)

    // Encode transfer with ERC-8021 Builder Code attribution
    const transferData = iface.encodeFunctionData("transfer", [recipientAddress, tokenAmountWei])
    const attributedData = BUILDER_CODE 
      ? appendBuilderAttribution(transferData) 
      : transferData
    
    if (BUILDER_CODE) {
      console.log(`[v0] Appending ERC-8021 attribution with Builder Code: ${BUILDER_CODE}`)
    }

    // Build and sign tx
    const tx = ethers.Transaction.from({
      type: 2,
      chainId: 8453,
      nonce,
      to: selectedToken.address,
      data: attributedData,
      value: 0n,
      gasLimit: 100000n,
      maxFeePerGas: gasPrice * 2n,
      maxPriorityFeePerGas: gasPrice > 1000000n ? gasPrice / 2n : 1000000n,
    })

    const signedTx = await wallet.signTransaction(tx)
    console.log(`Transaction signed, broadcasting...`)

    const txHash = await rpcCall("eth_sendRawTransaction", [signedTx])
    console.log(`Tx sent: ${txHash}`)

    // Wait for receipt
    let receipt = null
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 2000))
      try {
        receipt = await rpcCall("eth_getTransactionReceipt", [txHash])
        if (receipt) break
      } catch { /* not ready yet */ }
    }

    const txSuccess = receipt ? receipt.status === "0x1" : true
    if (txSuccess) {
      console.log(`Distribution successful: ${txHash}`)
      return NextResponse.json({
        success: true,
        transactionHash: txHash,
        tokenAmount,
        recipientAddress,
        blockNumber: receipt ? Number(receipt.blockNumber) : null,
        tokenSymbol: selectedToken.symbol,
        tokenName: selectedToken.name,
      })
    } else {
      console.error("Transaction reverted")
      return NextResponse.json({
        success: false,
        error: "Transaction reverted",
        tokenAmount,
        recipientAddress,
      })
    }
  } catch (error) {
    console.error("[v0] Token distribution error:", error)

    let errorMessage = "Unknown error occurred"
    if (error instanceof Error) {
      errorMessage = error.message
      console.error("[v0] Error details:", error.stack)

      // Handle specific error types
      if (errorMessage.includes("insufficient funds")) {
        errorMessage = "Insufficient ETH for gas fees in distribution wallet"
      } else if (errorMessage.includes("nonce")) {
        errorMessage = "Transaction nonce error, please try again"
      } else if (errorMessage.includes("gas")) {
        errorMessage = "Gas estimation failed, network may be congested"
      }
    }

    return NextResponse.json({
      success: false,
      error: errorMessage,
      tokenAmount: 0,
      recipientAddress: "",
    })
  }
}

export async function GET(request: NextRequest) {
  try {
    if (!DISTRIBUTION_CONFIG.distributionWalletPrivateKey) {
      return NextResponse.json({
        error: "Distribution wallet not configured",
        configured: false,
      })
    }

    // Derive wallet address from private key (offline, no provider needed)
    const wallet = new ethers.Wallet(DISTRIBUTION_CONFIG.distributionWalletPrivateKey!)
    const walletAddress = wallet.address

    // Get ETH balance via raw RPC
    const ethBalanceHex = await rpcCall("eth_getBalance", [walletAddress, "latest"])

    // Get all token balances via raw RPC
    const iface = new ethers.Interface(ERC20_ABI)
    const tokenBalances = await Promise.all(
      Object.entries(TOKENS).map(async ([key, token]) => {
        const balanceOfData = iface.encodeFunctionData("balanceOf", [walletAddress])
        const balanceHex = await rpcCall("eth_call", [
          { to: token.address, data: balanceOfData }, "latest",
        ])
        return {
          symbol: token.symbol,
          name: token.name,
          address: token.address,
          balance: ethers.formatUnits(BigInt(balanceHex), token.decimals),
        }
      }),
    )

    return NextResponse.json({
      configured: true,
      distributionWallet: walletAddress,
      ethBalance: ethers.formatEther(BigInt(ethBalanceHex)),
      tokens: tokenBalances,
      chainId: DISTRIBUTION_CONFIG.chainId,
    })
  } catch (error) {
    console.error("Distribution wallet status error:", error)
    return NextResponse.json({
      error: "Failed to check distribution wallet status",
      configured: false,
    })
  }
}
