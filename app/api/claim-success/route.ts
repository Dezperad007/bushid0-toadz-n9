import { type NextRequest, NextResponse } from "next/server"
import { pointsDatabase } from "@/lib/database"
import { ethers } from "ethers"

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    console.log("Claim success callback:", body)

    const { fid, walletAddress, transactionHash, pointsUsed, tokenAmount, tokenSymbol } = body

    if (!pointsUsed || typeof pointsUsed !== "number" || pointsUsed <= 0) {
      console.error("Invalid pointsUsed value:", pointsUsed)
      return NextResponse.json({ error: "Invalid points value" }, { status: 400 })
    }

    if (!transactionHash || typeof transactionHash !== "string") {
      console.error("Invalid transactionHash:", transactionHash)
      return NextResponse.json({ error: "Transaction hash required" }, { status: 400 })
    }

    let userFid: number | null = null

    // Method 1: Check for FID in headers (Farcaster authenticated)
    const headerFid = request.headers.get("X-User-FID")
    if (headerFid) {
      userFid = Number.parseInt(headerFid)
    }

    // Method 2: Use FID from body
    if (!userFid && fid) {
      userFid = Number.parseInt(fid)
    }

    // Method 3: Generate pseudo-FID from wallet address
    if (!userFid && walletAddress) {
      const addressHash = ethers.keccak256(ethers.toUtf8Bytes(walletAddress.toLowerCase()))
      userFid = (Math.abs(Number.parseInt(addressHash.slice(2, 10), 16)) % 1000000) + 2000000
    }

    if (!userFid || isNaN(userFid)) {
      console.error("Could not determine valid FID:", { fid, walletAddress, userFid })
      return NextResponse.json({ error: "FID or wallet address required" }, { status: 400 })
    }

    console.log(`Deducting ${pointsUsed} points from FID ${userFid} after successful claim`)

    const tokensReceived = tokenAmount ? Number.parseFloat(tokenAmount) : 1

    // Deduct points from user's available balance
    const deductSuccess = await pointsDatabase.deductPoints(userFid, pointsUsed, tokensReceived, transactionHash)

    if (!deductSuccess) {
      console.error(`Failed to deduct points for FID ${userFid} - deductPoints returned false`)
      const currentUser = await pointsDatabase.getUser(userFid)
      console.error(`Current user state:`, {
        availablePoints: currentUser?.available_points,
        totalPoints: currentUser?.total_points,
        pointsToDeduct: pointsUsed,
      })
      return NextResponse.json(
        {
          error: "Failed to deduct points",
          details: "Points deduction returned false - possibly insufficient points or database error",
        },
        { status: 500 },
      )
    }

    // Record the claim in database
    await pointsDatabase.recordClaim({
      fid: userFid,
      token_symbol: tokenSymbol || "UNKNOWN",
      amount: tokenAmount || "0",
      points_used: pointsUsed,
      recipient_address: walletAddress || "",
      transaction_hash: transactionHash,
      is_live: true,
      claimed_at: new Date().toISOString(),
    })

    console.log(`Successfully recorded claim for FID ${userFid}`)

    // Get updated user data
    const updatedUser = await pointsDatabase.getUser(userFid)

    return NextResponse.json({
      success: true,
      updatedPoints: {
        totalPoints: updatedUser?.total_points || 0,
        availablePoints: updatedUser?.available_points || 0,
        claimedTokens: updatedUser?.claimed_tokens || 0,
      },
    })
  } catch (error) {
    console.error("Claim success callback error:", error)
    if (error instanceof Error) {
      console.error("Error stack:", error.stack)
    }
    return NextResponse.json(
      {
        error: "Failed to process claim success",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}
