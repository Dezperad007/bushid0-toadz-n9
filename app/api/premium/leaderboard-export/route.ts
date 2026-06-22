import { type NextRequest, NextResponse } from "next/server"
import { generatePaymentRequest, verifyPayment, extractPaymentProof } from "@/lib/x402-payment"
import { db } from "@/lib/database"

// Premium endpoint: Export leaderboard data
// Cost: $0.005 USDC per request

const ENDPOINT_PRICE = "0.005" // USDC

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const format = searchParams.get("format") || "json" // json or csv
    const limit = Number.parseInt(searchParams.get("limit") || "100")

    // Check for payment proof
    const paymentProof = extractPaymentProof(request)

    if (!paymentProof) {
      // No payment provided - return 402 Payment Required
      const paymentDetails = generatePaymentRequest(ENDPOINT_PRICE, "/api/premium/leaderboard-export")

      return NextResponse.json(
        {
          error: "Payment Required",
          message: "Leaderboard export requires payment",
          payment: paymentDetails,
          formats: ["json", "csv"],
          instructions: "Send USDC payment and retry with X-PAYMENT header containing transaction hash",
        },
        {
          status: 402,
          headers: {
            "X-Payment-Required": "true",
            "X-Payment-Amount": ENDPOINT_PRICE,
            "X-Payment-Currency": "USDC",
          },
        },
      )
    }

    // Verify payment
    const verification = await verifyPayment(
      paymentProof,
      ENDPOINT_PRICE,
      generatePaymentRequest(ENDPOINT_PRICE, "/api/premium/leaderboard-export").recipient,
    )

    if (!verification) {
      return NextResponse.json({ error: "Invalid payment" }, { status: 402 })
    }

    // Payment verified - provide leaderboard export
    const leaderboard = await db.getLeaderboard(limit)

    if (format === "csv") {
      // Generate CSV
      const headers = [
        "Rank",
        "FID",
        "Username",
        "Total Points",
        "Available Points",
        "Claimed Tokens",
        "Streak Days",
        "Games Played",
        "High Score",
      ]
      const rows = leaderboard.map((user, index) => [
        index + 1,
        user.fid,
        user.username || `user_${user.fid}`,
        user.total_points,
        user.available_points,
        user.claimed_tokens,
        user.streak_days,
        user.games_played,
        user.high_score,
      ])

      const csv = [headers, ...rows].map((row) => row.join(",")).join("\n")

      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="toad-tracker-leaderboard-${Date.now()}.csv"`,
          "X-Payment-Response": "verified",
          "X-Payment-Transaction": verification.transactionHash,
        },
      })
    }

    // Return JSON format
    const exportData = {
      leaderboard: leaderboard.map((user, index) => ({
        rank: index + 1,
        fid: user.fid,
        username: user.username || `user_${user.fid}`,
        displayName: user.display_name,
        totalPoints: user.total_points,
        availablePoints: user.available_points,
        claimedTokens: user.claimed_tokens,
        streakDays: user.streak_days,
        gamesPlayed: user.games_played,
        highScore: user.high_score,
        totalScore: user.total_score,
        lastActivity: user.last_activity,
      })),
      exportedAt: new Date().toISOString(),
      totalUsers: leaderboard.length,
      payment: {
        verified: true,
        transactionHash: verification.transactionHash,
      },
    }

    return NextResponse.json(exportData, {
      headers: {
        "X-Payment-Response": "verified",
        "X-Payment-Transaction": verification.transactionHash,
      },
    })
  } catch (error) {
    console.error("Leaderboard export error:", error)
    return NextResponse.json({ error: "Failed to export leaderboard" }, { status: 500 })
  }
}
