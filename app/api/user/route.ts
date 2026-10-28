import { type NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  try {
    // Get the authorization header from Farcaster
    const authHeader = request.headers.get("authorization")

    if (!authHeader) {
      return NextResponse.json({ error: "No authorization header" }, { status: 401 })
    }

    // In a real app, you would verify the Farcaster token here
    // For now, we'll return mock data
    const mockUserData = {
      username: "ToadTracker",
      points: "1,250",
      transactions: "42",
      items: "7",
      tobyHoldings: "15.5",
    }

    return NextResponse.json(mockUserData)
  } catch (error) {
    console.error("User API error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
