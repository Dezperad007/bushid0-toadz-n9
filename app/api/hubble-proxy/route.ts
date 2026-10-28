import { type NextRequest, NextResponse } from "next/server"

// Hubble API proxy to handle CORS and provide a clean interface
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const endpoint = searchParams.get("endpoint")
  const fid = searchParams.get("fid")
  const pageSize = searchParams.get("pageSize") || "100"
  const pageToken = searchParams.get("pageToken") || ""
  const reverse = searchParams.get("reverse") || "1"

  if (!endpoint) {
    return NextResponse.json(
      {
        errCode: "bad_request.validation_failure",
        presentable: false,
        name: "HubError",
        code: 3,
        details: "endpoint parameter is required",
        metadata: {
          errcode: ["bad_request.validation_failure"],
        },
      },
      { status: 400 },
    )
  }

  const params = new URLSearchParams()

  if (endpoint === "info") {
    const dbstats = searchParams.get("dbstats")
    if (dbstats) params.append("dbstats", dbstats)
  }

  try {
    // Default to a public Hubble instance
    const hubbleServer = process.env.HUBBLE_SERVER || "https://nemes.farcaster.xyz:2281"

    let hubbleUrl = `${hubbleServer}/v1/${endpoint}`

    // Build query parameters
    if (fid) params.append("fid", fid)
    if (pageSize) params.append("pageSize", pageSize)
    if (pageToken) params.append("pageToken", pageToken)
    if (reverse) params.append("reverse", reverse)

    if (params.toString()) {
      hubbleUrl += `?${params.toString()}`
    }

    console.log(`🔗 Proxying Hubble request: ${hubbleUrl}`)

    const response = await fetch(hubbleUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "ToadTracker/1.0",
      },
      // Add timeout
      signal: AbortSignal.timeout(10000),
    })

    if (!response.ok) {
      console.error(`❌ Hubble API error: ${response.status} ${response.statusText}`)

      // Try to parse error response
      let errorData
      try {
        errorData = await response.json()
      } catch {
        errorData = {
          errCode: "hubble_api_error",
          presentable: false,
          name: "HubbleError",
          code: response.status,
          details: `Hubble API returned ${response.status}: ${response.statusText}`,
          metadata: {
            errcode: ["hubble_api_error"],
            status: response.status,
            statusText: response.statusText,
          },
        }
      }

      return NextResponse.json(errorData, { status: response.status })
    }

    const data = await response.json()
    console.log(`✅ Hubble API success: ${Object.keys(data).join(", ")}`)

    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "public, max-age=60", // Cache for 1 minute
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    })
  } catch (error) {
    console.error("❌ Hubble proxy error:", error)

    const errorResponse = {
      errCode: "internal_server_error",
      presentable: false,
      name: "ProxyError",
      code: 500,
      details: error instanceof Error ? error.message : "Unknown error occurred",
      metadata: {
        errcode: ["internal_server_error"],
        error: error instanceof Error ? error.message : "Unknown error",
      },
    }

    return NextResponse.json(errorResponse, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  return NextResponse.json(
    {
      errCode: "method_not_allowed",
      presentable: false,
      name: "MethodError",
      code: 405,
      details: "POST method not supported for Hubble proxy",
      metadata: {
        errcode: ["method_not_allowed"],
      },
    },
    { status: 405 },
  )
}
