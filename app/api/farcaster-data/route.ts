import { type NextRequest, NextResponse } from "next/server"
import { internalOrigin } from "@/lib/internal-url"

// Enhanced Farcaster data fetching with proper error handling
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const fid = searchParams.get("fid")
  const action = searchParams.get("action") || "profile"

  if (!fid) {
    return NextResponse.json(
      {
        success: false,
        error: "FID parameter is required",
        errCode: "bad_request.validation_failure",
      },
      { status: 400 },
    )
  }

  try {
    console.log(`🔍 Fetching Farcaster data for FID ${fid}, action: ${action}`)

    // Server-side fetch() requires an ABSOLUTE URL -- relative "/api/..." throws
    // "Failed to parse URL" in Node. Build the origin once for all proxy calls.
    const origin = internalOrigin(request.nextUrl)

    const results: any = {
      success: true,
      fid: Number.parseInt(fid),
      action,
      timestamp: new Date().toISOString(),
    }

    switch (action) {
      case "profile":
        // Get user profile data
        const profileResponse = await fetch(`${origin}/api/hubble-proxy?endpoint=userDataByFid&fid=${fid}`)
        if (profileResponse.ok) {
          const profileData = await profileResponse.json()
          results.profile = profileData
        }
        break

      case "casts":
        // Get recent casts
        const castsResponse = await fetch(`${origin}/api/hubble-proxy?endpoint=castsByFid&fid=${fid}&pageSize=10&reverse=1`)
        if (castsResponse.ok) {
          const castsData = await castsResponse.json()
          results.casts = castsData
        }
        break

      case "followers":
        // Get follower count
        const followersResponse = await fetch(`${origin}/api/hubble-proxy?endpoint=linksByFid&fid=${fid}&linkType=follow`)
        if (followersResponse.ok) {
          const followersData = await followersResponse.json()
          results.followers = followersData
        }
        break

      case "all":
        // Get comprehensive data
        const [profileRes, castsRes, followersRes] = await Promise.allSettled([
          fetch(`${origin}/api/hubble-proxy?endpoint=userDataByFid&fid=${fid}`),
          fetch(`${origin}/api/hubble-proxy?endpoint=castsByFid&fid=${fid}&pageSize=5&reverse=1`),
          fetch(`${origin}/api/hubble-proxy?endpoint=linksByFid&fid=${fid}&linkType=follow`),
        ])

        if (profileRes.status === "fulfilled" && profileRes.value.ok) {
          results.profile = await profileRes.value.json()
        }
        if (castsRes.status === "fulfilled" && castsRes.value.ok) {
          results.casts = await castsRes.value.json()
        }
        if (followersRes.status === "fulfilled" && followersRes.value.ok) {
          results.followers = await followersRes.value.json()
        }
        break

      default:
        return NextResponse.json(
          {
            success: false,
            error: `Unknown action: ${action}`,
            errCode: "bad_request.invalid_action",
          },
          { status: 400 },
        )
    }

    console.log(`✅ Farcaster data fetched successfully for FID ${fid}`)

    return NextResponse.json(results, {
      headers: {
        "Cache-Control": "public, max-age=300", // Cache for 5 minutes
        "Access-Control-Allow-Origin": "*",
      },
    })
  } catch (error) {
    console.error("❌ Farcaster data fetch error:", error)

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error occurred",
        errCode: "internal_server_error",
        fid: Number.parseInt(fid),
        action,
        timestamp: new Date().toISOString(),
      },
      { status: 500 },
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { fids, action = "profile" } = body

    if (!fids || !Array.isArray(fids)) {
      return NextResponse.json(
        {
          success: false,
          error: "fids array is required",
          errCode: "bad_request.validation_failure",
        },
        { status: 400 },
      )
    }

    console.log(`🔍 Batch fetching Farcaster data for ${fids.length} FIDs`)

    const results = await Promise.allSettled(
      fids.map(async (fid) => {
        const response = await fetch(`${internalOrigin(request.nextUrl)}/api/farcaster-data?fid=${fid}&action=${action}`)
        if (response.ok) {
          return await response.json()
        }
        throw new Error(`Failed to fetch data for FID ${fid}`)
      }),
    )

    const successful = results
      .filter((result) => result.status === "fulfilled")
      .map((result) => (result as PromiseFulfilledResult<any>).value)

    const failed = results
      .filter((result) => result.status === "rejected")
      .map((result, index) => ({
        fid: fids[index],
        error: (result as PromiseRejectedResult).reason.message,
      }))

    return NextResponse.json({
      success: true,
      results: successful,
      failed,
      total: fids.length,
      successful: successful.length,
      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error("❌ Batch Farcaster data fetch error:", error)

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error occurred",
        errCode: "internal_server_error",
        timestamp: new Date().toISOString(),
      },
      { status: 500 },
    )
  }
}
