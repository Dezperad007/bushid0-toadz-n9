import { NextResponse } from "next/server"
import { ethers } from "ethers"

// Lightweight endpoint - returns distribution wallet address derived from private key
// NO RPC calls, NO rate limiting issues
export async function GET() {
  try {
    const privateKey = process.env.DISTRIBUTION_WALLET_PRIVATE_KEY
    if (!privateKey) {
      return NextResponse.json({ error: "Not configured" }, { status: 500 })
    }

    const wallet = new ethers.Wallet(privateKey)

    return NextResponse.json({
      distributionWallet: wallet.address,
      claimFee: "0.000005", // ~$0.017 in ETH
    }, {
      headers: {
        "Cache-Control": "public, max-age=3600", // Cache for 1 hour - address never changes
      },
    })
  } catch {
    return NextResponse.json({ error: "Configuration error" }, { status: 500 })
  }
}
