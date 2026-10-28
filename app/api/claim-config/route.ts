import { NextResponse } from "next/server"
import { ethers } from "ethers"

// Lightweight endpoint - returns the distribution wallet address.
// Reads the public address env var; the private key is only ever loaded
// where a transaction is actually signed.
export async function GET() {
  const configured = process.env.DISTRIBUTION_WALLET_ADDRESS
  if (!configured || !ethers.isAddress(configured)) {
    return NextResponse.json({ error: "Not configured" }, { status: 500 })
  }

  return NextResponse.json(
    {
      distributionWallet: ethers.getAddress(configured),
      claimFee: "0.000005", // ~$0.017 in ETH
    },
    {
      headers: {
        "Cache-Control": "public, max-age=3600", // Cache for 1 hour - address never changes
      },
    },
  )
}
