import { type NextRequest, NextResponse } from "next/server"
import { ethers } from "ethers"

// Token configurations
const TOKENS = {
  TOBY: {
    address: "0xb8d98a102b0079b69ffbc760c8d857a31653e56e",
    decimals: 18,
    symbol: "TOBY",
  },
  TABOSHI: {
    address: "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f",
    decimals: 18,
    symbol: "TABOSHI",
  },
  PATIENCE: {
    address: "0x6d96f18f00b815b2109a3766e79f6a7ad7785624",
    decimals: 18,
    symbol: "PATIENCE",
  },
  BUSHID0TOADZ7: {
    address: "0x28736234cb2d7b305ce07157f6bc07daca08f3b7",
    decimals: 18,
    symbol: "BUSHID0TOADZ7",
  },
}

const DISTRIBUTION_CONFIG = {
  distributionWalletPrivateKey: process.env.DISTRIBUTION_WALLET_PRIVATE_KEY,
  distributionWalletAddress: process.env.DISTRIBUTION_WALLET_ADDRESS,
  rpcUrl: "https://mainnet.base.org",
  chainId: 8453,
}

const ERC20_ABI = [
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
]

interface BatchDistributionRequest {
  recipients: Array<{
    address: string
    tokenSymbol: keyof typeof TOKENS
    amount: number
  }>
}

interface BatchDistributionResponse {
  success: boolean
  transactionHash?: string
  error?: string
  distributionCount: number
  gasUsed?: string
}

// ============================================================================
// SECURITY: This endpoint requires admin authentication.
// ============================================================================
const ADMIN_SECRET = process.env.ADMIN_SECRET || process.env.DISTRIBUTION_WALLET_PRIVATE_KEY?.slice(-16)

/**
 * Batch token distribution endpoint
 * Sends tokens to multiple recipients in a single transaction
 * REQUIRES ADMIN AUTHENTICATION
 */
export async function POST(request: NextRequest): Promise<NextResponse<BatchDistributionResponse>> {
  try {
    // SECURITY: Verify admin auth header
    const adminAuth = request.headers.get("X-Admin-Auth")
    if (!ADMIN_SECRET || adminAuth !== ADMIN_SECRET) {
      console.error("[SECURITY] Unauthorized attempt to call /api/batch-distribution")
      return NextResponse.json({
        success: false,
        error: "Unauthorized",
        distributionCount: 0,
      }, { status: 403 })
    }

    const body: BatchDistributionRequest = await request.json()
    const { recipients } = body

    console.log(`[v0] Batch distribution request for ${recipients.length} recipients`)

    if (!recipients || recipients.length === 0) {
      return NextResponse.json({
        success: false,
        error: "No recipients provided",
        distributionCount: 0,
      })
    }

    // Validate all recipients
    for (const recipient of recipients) {
      if (!ethers.isAddress(recipient.address)) {
        return NextResponse.json({
          success: false,
          error: `Invalid address: ${recipient.address}`,
          distributionCount: 0,
        })
      }

      if (!TOKENS[recipient.tokenSymbol]) {
        return NextResponse.json({
          success: false,
          error: `Invalid token symbol: ${recipient.tokenSymbol}`,
          distributionCount: 0,
        })
      }
    }

    if (!DISTRIBUTION_CONFIG.distributionWalletPrivateKey) {
      return NextResponse.json({
        success: false,
        error: "Distribution wallet not configured",
        distributionCount: 0,
      })
    }

    const provider = new ethers.JsonRpcProvider(DISTRIBUTION_CONFIG.rpcUrl)
    const distributionWallet = new ethers.Wallet(DISTRIBUTION_CONFIG.distributionWalletPrivateKey, provider)

    // Group recipients by token for efficient processing
    const recipientsByToken: Record<string, typeof recipients> = {}
    for (const recipient of recipients) {
      if (!recipientsByToken[recipient.tokenSymbol]) {
        recipientsByToken[recipient.tokenSymbol] = []
      }
      recipientsByToken[recipient.tokenSymbol].push(recipient)
    }

    const results: string[] = []

    // Process each token type
    for (const [tokenSymbol, tokenRecipients] of Object.entries(recipientsByToken)) {
      const token = TOKENS[tokenSymbol as keyof typeof TOKENS]
      const tokenContract = new ethers.Contract(token.address, ERC20_ABI, distributionWallet)

      console.log(`[v0] Processing ${tokenRecipients.length} transfers for ${tokenSymbol}`)

      // Execute transfers sequentially (can be optimized with multicall)
      for (const recipient of tokenRecipients) {
        const amountWei = ethers.parseUnits(recipient.amount.toString(), token.decimals)

        const tx = await tokenContract.transfer(recipient.address, amountWei)
        const receipt = await tx.wait()

        results.push(receipt.hash)
        console.log(`[v0] Transferred ${recipient.amount} ${tokenSymbol} to ${recipient.address}: ${receipt.hash}`)
      }
    }

    return NextResponse.json({
      success: true,
      transactionHash: results[0], // Return first tx hash
      distributionCount: recipients.length,
      gasUsed: "multiple transactions",
    })
  } catch (error) {
    console.error("[v0] Batch distribution error:", error)
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
      distributionCount: 0,
    })
  }
}
