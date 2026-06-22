import { type NextRequest, NextResponse } from "next/server"
import { generatePaymentRequest, verifyPayment, extractPaymentProof } from "@/lib/x402-payment"
import { db } from "@/lib/database"

// Premium endpoint: Advanced user analytics
// Cost: $0.01 USDC per request

const ENDPOINT_PRICE = "0.01" // USDC

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const fid = searchParams.get("fid")

    if (!fid) {
      return NextResponse.json({ error: "FID required" }, { status: 400 })
    }

    // Check for payment proof
    const paymentProof = extractPaymentProof(request)

    if (!paymentProof) {
      // No payment provided - return 402 Payment Required
      const paymentDetails = generatePaymentRequest(ENDPOINT_PRICE, "/api/premium/advanced-analytics")

      return NextResponse.json(
        {
          error: "Payment Required",
          message: "This premium endpoint requires payment",
          payment: paymentDetails,
          instructions: "Send USDC payment and retry with X-PAYMENT header containing transaction hash",
        },
        {
          status: 402,
          headers: {
            "X-Payment-Required": "true",
            "X-Payment-Amount": ENDPOINT_PRICE,
            "X-Payment-Currency": "USDC",
            "X-Payment-Recipient": paymentDetails.recipient,
          },
        },
      )
    }

    // Verify payment
    const verification = await verifyPayment(
      paymentProof,
      ENDPOINT_PRICE,
      generatePaymentRequest(ENDPOINT_PRICE, "/api/premium/advanced-analytics").recipient,
    )

    if (!verification) {
      return NextResponse.json(
        {
          error: "Invalid payment",
          message: "Payment verification failed",
        },
        { status: 402 },
      )
    }

    // Payment verified - provide premium content
    const userFid = Number.parseInt(fid)
    const user = await db.getUser(userFid)

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    // Get detailed analytics
    const activities = await db.getActivities(userFid, 100)
    const claims = await db.getClaims(userFid, 50)

    // Calculate advanced metrics
    const activityByType = activities.reduce(
      (acc, activity) => {
        acc[activity.activity_type] = (acc[activity.activity_type] || 0) + 1
        return acc
      },
      {} as Record<string, number>,
    )

    const pointsByType = activities.reduce(
      (acc, activity) => {
        acc[activity.activity_type] = (acc[activity.activity_type] || 0) + activity.points_earned
        return acc
      },
      {} as Record<string, number>,
    )

    const totalClaimed = claims.reduce((sum, claim) => sum + claim.amount, 0)
    const totalPointsUsed = claims.reduce((sum, claim) => sum + claim.points_used, 0)

    const analytics = {
      user: {
        fid: user.fid,
        username: user.username,
        totalPoints: user.total_points,
        availablePoints: user.available_points,
        claimedTokens: user.claimed_tokens,
        streakDays: user.streak_days,
      },
      activities: {
        total: activities.length,
        byType: activityByType,
        pointsByType,
        recentActivities: activities.slice(0, 10).map((a) => ({
          type: a.activity_type,
          points: a.points_earned,
          timestamp: a.created_at,
        })),
      },
      claims: {
        total: claims.length,
        totalTokensClaimed: totalClaimed,
        totalPointsUsed: totalPointsUsed,
        averageClaimSize: claims.length > 0 ? totalClaimed / claims.length : 0,
        recentClaims: claims.slice(0, 5).map((c) => ({
          amount: c.amount,
          pointsUsed: c.points_used,
          timestamp: c.claimed_at,
        })),
      },
      engagement: {
        gamesPlayed: user.games_played,
        highScore: user.high_score,
        totalScore: user.total_score,
        treasuresFound: user.treasures_found,
        timePlayedMinutes: user.time_played_minutes,
      },
      payment: {
        verified: true,
        transactionHash: verification.transactionHash,
        amount: verification.amount,
        timestamp: verification.timestamp,
      },
    }

    return NextResponse.json(analytics, {
      headers: {
        "X-Payment-Response": "verified",
        "X-Payment-Transaction": verification.transactionHash,
      },
    })
  } catch (error) {
    console.error("Premium analytics error:", error)
    return NextResponse.json({ error: "Failed to generate analytics" }, { status: 500 })
  }
}
