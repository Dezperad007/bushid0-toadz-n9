import { type NextRequest, NextResponse } from "next/server"

// Manifest validation and health check endpoint
export async function GET(request: NextRequest) {
  try {
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://toadtracker.vercel.app"

    console.log("🔍 Checking manifest and endpoints...")

    // Check farcaster.json manifest
    const manifestResponse = await fetch(`${baseUrl}/.well-known/farcaster.json`)
    const manifestStatus = manifestResponse.status
    let manifestData = null
    let manifestError = null

    if (manifestResponse.ok) {
      try {
        manifestData = await manifestResponse.json()
      } catch (error) {
        manifestError = "Invalid JSON in manifest"
      }
    } else {
      manifestError = `HTTP ${manifestStatus}: ${manifestResponse.statusText}`
    }

    // Check required endpoints
    const endpointChecks = await Promise.allSettled([
      fetch(`${baseUrl}/api/webhook`).then((r) => ({ endpoint: "/api/webhook", status: r.status, ok: r.ok })),
      fetch(`${baseUrl}/api/og-image`).then((r) => ({ endpoint: "/api/og-image", status: r.status, ok: r.ok })),
      fetch(`${baseUrl}/icon.png`).then((r) => ({ endpoint: "/icon.png", status: r.status, ok: r.ok })),
      fetch(`${baseUrl}/api/frame`).then((r) => ({ endpoint: "/api/frame", status: r.status, ok: r.ok })),
    ])

    const endpoints = endpointChecks.map((result, index) => {
      if (result.status === "fulfilled") {
        return result.value
      } else {
        return {
          endpoint: ["/api/webhook", "/api/og-image", "/icon.png", "/api/frame"][index],
          status: 0,
          ok: false,
          error: result.reason.message,
        }
      }
    })

    // Validate manifest structure
    const manifestValidation = {
      hasAccountAssociation: !!manifestData?.accountAssociation,
      hasFrame: !!manifestData?.frame,
      hasRequiredFrameFields: !!(
        manifestData?.frame?.name &&
        manifestData?.frame?.iconUrl &&
        manifestData?.frame?.homeUrl
      ),
      hasOptionalFields: !!(
        manifestData?.frame?.subtitle &&
        manifestData?.frame?.description &&
        manifestData?.frame?.primaryCategory
      ),
      missingFields: [],
    }

    // Check for missing required fields
    const requiredFields = [
      "frame.name",
      "frame.iconUrl",
      "frame.homeUrl",
      "frame.subtitle",
      "frame.description",
      "frame.primaryCategory",
    ]

    requiredFields.forEach((field) => {
      const keys = field.split(".")
      let value = manifestData
      for (const key of keys) {
        value = value?.[key]
      }
      if (!value) {
        manifestValidation.missingFields.push(field)
      }
    })

    const overallHealth = {
      manifestOk: manifestResponse.ok && !manifestError,
      endpointsOk: endpoints.every((e) => e.ok),
      validationOk: manifestValidation.hasRequiredFrameFields && manifestValidation.hasOptionalFields,
      allGood: false,
    }

    overallHealth.allGood = overallHealth.manifestOk && overallHealth.endpointsOk && overallHealth.validationOk

    const result = {
      success: true,
      timestamp: new Date().toISOString(),
      baseUrl,
      manifest: {
        url: `${baseUrl}/.well-known/farcaster.json`,
        status: manifestStatus,
        ok: manifestResponse.ok,
        error: manifestError,
        data: manifestData,
        validation: manifestValidation,
      },
      endpoints,
      health: overallHealth,
      recommendations: [],
    }

    // Add recommendations
    if (!overallHealth.manifestOk) {
      result.recommendations.push("Fix manifest file accessibility and JSON structure")
    }
    if (!overallHealth.endpointsOk) {
      result.recommendations.push("Ensure all required endpoints return successful HTTP status codes")
    }
    if (!overallHealth.validationOk) {
      result.recommendations.push(`Add missing manifest fields: ${manifestValidation.missingFields.join(", ")}`)
    }
    if (overallHealth.allGood) {
      result.recommendations.push("✅ All checks passed! Manifest is ready for production.")
    }

    console.log(`📊 Manifest check complete. Overall health: ${overallHealth.allGood ? "✅ GOOD" : "❌ ISSUES"}`)

    return NextResponse.json(result, {
      status: overallHealth.allGood ? 200 : 207, // 207 = Multi-Status (partial success)
      headers: {
        "Cache-Control": "no-cache",
        "Access-Control-Allow-Origin": "*",
      },
    })
  } catch (error) {
    console.error("❌ Manifest check error:", error)

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error occurred",
        timestamp: new Date().toISOString(),
      },
      { status: 500 },
    )
  }
}
