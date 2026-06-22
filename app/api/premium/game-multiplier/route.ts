import { type NextRequest, NextResponse } from "next/server"
import { generatePaymentRequest, verifyPayment, extractPaymentProof } from "@/lib/x402-payment"
import { db } from "@/lib/database"

// Premium endpoint: Activate score multiplier for games
// Cost: $0.01 USDC for 2x multiplier (1 hour)
// Cost: $0.02 USDC for 3x multiplier (1 hour)

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { fid, multiplier = 2 } = body

    if (!fid) {
      return NextResponse.json({ error: "FID required" }, { status: 400 })
    }

    if (![2, 3].includes(multiplier)) {
      return NextResponse.json({ error: "Multiplier must be 2 or 3" }, { status: 400 })
    }

    const price = multiplier === 2 ? "0.01" : "0.02"

    // Check for payment proof
    const paymentProof = extractPaymentProof(request)

    if (!paymentProof) {
      // No payment provided - return 402 Payment Required
      const paymentDetails = generatePaymentRequest(price, "/api/premium/game-multiplier")

      return NextResponse.json(
        {
          error: "Payment Required",
          message: `${multiplier}x score multiplier requires payment`,
          payment: paymentDetails,
          multiplierOptions: [
            { multiplier: 2, price: "$0.01 USDC", duration: "1 hour" },
            { multiplier: 3, price: "$0.02 USDC", duration: "1 hour" },
          ],
          instructions: "Send USDC payment and retry with X-PAYMENT header containing transaction hash",
        },
        {
          status: 402,
          headers: {
            "X-Payment-Required": "true",
            "X-Payment-Amount": price,
            "X-Payment-Currency": "USDC",
          },
        },
      )
    }

    // Verify payment
    const verification = await verifyPayment(
      paymentProof,
      price,
      generatePaymentRequest(price, "/api/premium/game-multiplier").recipient,
    )

    if (!verification) {
      return NextResponse.json({ error: "Invalid payment" }, { status: 402 })
    }

    // Payment verified - activate multiplier
    const userFid = Number.parseInt(fid)
    const user = await db.getUser(userFid)

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    // Store multiplier activation (you can add a multipliers table to track this)
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000) // 1 hour from now

    // For now, we'll just return the activation details
    // In production, you'd store this in a database table
    const activation = {
      fid: userFid,
      multiplier,
      activatedAt: new Date().toISOString(),
      expiresAt: expiresAt.toISOString(),
      payment: {
        verified: true,
        transactionHash: verification.transactionHash,
        amount: verification.amount,
      },
    }

    return NextResponse.json(
      {
        success: true,
        message: `${multiplier}x score multiplier activated!`,
        activation,
      },
      {
        headers: {
          "X-Payment-Response": "verified",
          "X-Payment-Transaction": verification.transactionHash,
        },
      },
    )
  } catch (error) {
    console.error("Game multiplier error:", error)
    return NextResponse.json({ error: "Failed to activate multiplier" }, { status: 500 })
  }
}
