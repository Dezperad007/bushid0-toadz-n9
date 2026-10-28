import { type NextRequest, NextResponse } from "next/server"
import { getVerifiedFid, getVerifiedIdentity } from "@/lib/verified-identity"
import { walletToFid } from "@/lib/wallet-fid"
import { internalOrigin } from "@/lib/internal-url"
import { internalAuthHeaders } from "@/lib/internal-auth"

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const action = searchParams.get("action")

    // ENHANCED: Support multiple authentication methods
    let userFid: number | null = null

    // Read-only: prefer the verified identity (JWT or wallet session); fid/walletAddress query
    // params remain accepted for reads only (points are not secret).
    userFid = (await getVerifiedIdentity(request))?.fid ?? null
    const queryFid = searchParams.get("fid")
    if (!userFid && queryFid) userFid = Number.parseInt(queryFid)
    const walletAddress = searchParams.get("walletAddress")
    if (!userFid && walletAddress) userFid = walletToFid(walletAddress)

    if (!userFid) {
      return NextResponse.json({ error: "FID or wallet address required" }, { status: 400 })
    }

    console.log(`🔍 GET request - FID: ${userFid}, Action: ${action}`)

    // Forward to main points system on the SAME origin.
    // points-system always lives in this same app, so we must NOT forward to a
    // hardcoded production URL (NEXT_PUBLIC_BASE_URL) — doing so makes preview
    // deployments hit stale production code and vice-versa.
    const baseUrl = internalOrigin(request.nextUrl)
    const pointsUrl = new URL(`${baseUrl}/api/points-system`)
    pointsUrl.searchParams.set("fid", userFid.toString())
    if (action) {
      pointsUrl.searchParams.set("action", action)
    }

    console.log(`🔍 Forwarding GET to: ${pointsUrl.toString()}`)

    const response = await fetch(pointsUrl.toString(), {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    })

    if (!response.ok) {
      console.error(`Points system GET error: ${response.status} ${response.statusText}`)
      const errorText = await response.text()
      console.error(`Error details: ${errorText}`)
      return NextResponse.json({ error: "Points system error" }, { status: response.status })
    }

    const data = await response.json()
    return NextResponse.json(data)
  } catch (error) {
    console.error("Auth points GET error:", error)
    return NextResponse.json(
      {
        error: "Failed to fetch user points",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()

    // ENHANCED: Support multiple authentication methods
    let userFid: number | null = null

    // Writes require a verified Farcaster Quick Auth JWT. Header/body FID and
    // unsigned walletAddress are no longer trusted.
    // Farcaster Quick Auth JWT, or a SIWE wallet session cookie (wallet-only users,
    // keyed by their canonical pseudo-FID).
    const identity = await getVerifiedIdentity(request)
    userFid = identity?.fid ?? null
    if (!userFid) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    const { activityType, metadata = {} } = body

    if (!activityType) {
      return NextResponse.json({ error: "Activity type required" }, { status: 400 })
    }

    console.log(`🎯 Processing activity: ${activityType} for FID ${userFid}`)

    // Forward to main points system with proper URL construction
    const baseUrl = internalOrigin(request.nextUrl)
    const pointsUrl = `${baseUrl}/api/points-system`

    console.log(`[v0] Auth/points forwarding POST to: ${pointsUrl}`)
    console.log(`[v0] Request origin: ${request.nextUrl.origin}`)
    console.log(`[v0] NEXT_PUBLIC_BASE_URL env: ${process.env.NEXT_PUBLIC_BASE_URL}`)
    console.log(`[v0] Effective baseUrl: ${baseUrl}`)
    console.log(`[v0] Sending FID: ${userFid}, Activity: ${activityType}`)

    let response
    try {
      response = await fetch(pointsUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...internalAuthHeaders(),
        },
        body: JSON.stringify({
          fid: userFid,
          activityType,
          metadata,
          walletAddress: body.walletAddress,
        }),
      })
    } catch (fetchError) {
      console.error(`[v0] Fetch error calling ${pointsUrl}:`, fetchError)
      throw fetchError
    }

    console.log(`[v0] Response status from points-system: ${response.status}`)

    if (!response.ok) {
      console.error(`Points system POST error: ${response.status} ${response.statusText}`)
      const errorText = await response.text()
      console.error(`Error response: ${errorText}`)
      return NextResponse.json({ error: "Points system error" }, { status: response.status })
    }

    const result = await response.json()

    console.log(`🎯 Auth points activity processed: ${result.pointsEarned || 0} points earned`)

    return NextResponse.json(result)
  } catch (error) {
    console.error("Auth points POST error:", error)
    return NextResponse.json(
      {
        error: "Failed to add activity",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json()

    // ENHANCED: Support multiple authentication methods
    let userFid: number | null = null

    // Writes require a verified Farcaster Quick Auth JWT. Header/body FID and
    // unsigned walletAddress are no longer trusted.
    // Farcaster Quick Auth JWT, or a SIWE wallet session cookie (wallet-only users,
    // keyed by their canonical pseudo-FID).
    const identity = await getVerifiedIdentity(request)
    userFid = identity?.fid ?? null
    if (!userFid) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    // Handle claim completion update
    if (body.claimCompleted && body.pointsUsed) {
      console.log(`🎯 Updating user ${userFid} after successful claim`)
      console.log(`Points used: ${body.pointsUsed}, Tokens received: ${body.tokensReceived}`)

      // Forward to main points system
      const baseUrl = internalOrigin(request.nextUrl)
      const pointsUrl = `${baseUrl}/api/points-system`

      const response = await fetch(pointsUrl, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fid: userFid,
          pointsUsed: body.pointsUsed,
          tokensReceived: body.tokensReceived,
          transactionHash: body.transactionHash,
        }),
      })

      if (!response.ok) {
        console.error(`Points system PATCH error: ${response.status} ${response.statusText}`)
        const errorText = await response.text()
        console.error(`Error details: ${errorText}`)
        return NextResponse.json({ error: "Points system error" }, { status: response.status })
      }

      const result = await response.json()
      console.log(`🎯 User updated after claim:`, result)

      return NextResponse.json(result)
    }

    // Handle Base App profile update
    if (body.baseAppProfile) {
      console.log(`🎯 Updating Base App profile for user ${userFid}`)
      
      const baseUrl = internalOrigin(request.nextUrl)
      const pointsUrl = `${baseUrl}/api/points-system`

      const response = await fetch(pointsUrl, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fid: userFid,
          baseAppProfile: body.baseAppProfile,
        }),
      })

      if (!response.ok) {
        console.error(`Points system PATCH error: ${response.status} ${response.statusText}`)
        return NextResponse.json({ error: "Points system error" }, { status: response.status })
      }

      const result = await response.json()
      return NextResponse.json(result)
    }

    return NextResponse.json({ error: "Invalid PATCH request" }, { status: 400 })
  } catch (error) {
    console.error("Auth points PATCH error:", error)
    return NextResponse.json(
      {
        error: "Failed to update points",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}
