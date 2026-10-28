import { type NextRequest, NextResponse } from "next/server"

// Get comprehensive Hub information
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const includeDbStats = searchParams.get("dbstats") === "1" || searchParams.get("dbstats") === "true"

  try {
    const hubbleServer = process.env.HUBBLE_SERVER || "https://nemes.farcaster.xyz:2281"

    // Build the info URL
    let infoUrl = `${hubbleServer}/v1/info`
    if (includeDbStats) {
      infoUrl += "?dbstats=1"
    }

    console.log(`🔍 Fetching Hub info from: ${infoUrl}`)

    const response = await fetch(infoUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "ToadTracker/1.0",
      },
      signal: AbortSignal.timeout(10000),
    })

    if (!response.ok) {
      console.error(`❌ Hub info API error: ${response.status} ${response.statusText}`)

      return NextResponse.json(
        {
          success: false,
          error: `Hub API returned ${response.status}: ${response.statusText}`,
          status: response.status,
        },
        { status: response.status },
      )
    }

    const hubInfo = await response.json()
    console.log(`✅ Hub info retrieved: ${hubInfo.nickname || "Unknown Hub"}`)

    // Enhance the response with additional metadata
    const enhancedInfo = {
      success: true,
      timestamp: new Date().toISOString(),
      hubServer: hubbleServer,
      info: hubInfo,
      // Add computed fields for easier consumption
      computed: {
        isHealthy: !hubInfo.isSyncing && hubInfo.version,
        totalMessages: hubInfo.dbStats?.numMessages || 0,
        totalUsers: hubInfo.dbStats?.numFidEvents || 0,
        totalUsernames: hubInfo.dbStats?.numFnameEvents || 0,
        syncStatus: hubInfo.isSyncing ? "🔄 Syncing" : "✅ Synced",
        versionInfo: `v${hubInfo.version}`,
        operatorFid: hubInfo.hubOperatorFid,
      },
    }

    return NextResponse.json(enhancedInfo, {
      headers: {
        "Cache-Control": "public, max-age=30", // Cache for 30 seconds
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    })
  } catch (error) {
    console.error("❌ Hub info error:", error)

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to fetch hub info",
        timestamp: new Date().toISOString(),
      },
      { status: 500 },
    )
  }
}
