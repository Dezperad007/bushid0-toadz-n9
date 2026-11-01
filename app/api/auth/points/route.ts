import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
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
      let upstream: any = null
      try { upstream = JSON.parse(errorText) } catch { /* not json */ }
      return NextResponse.json(
        {
          error: upstream?.error || "Points system error",
          code: response.status === 429 ? "RATE_LIMITED" : response.status >= 500 ? "POINTS_SYSTEM_ERROR" : "POINTS_REJECTED",
          ...(upstream?.rateLimited ? { rateLimited: true } : {}),
        },
        { status: response.status },
      )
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
    const __jb69 = await parseJsonBody(request)
    if (!__jb69.ok) return badJsonResponse()
    const body = __jb69.data

    // ENHANCED: Support multiple authentication methods
    let userFid: number | null = null

    // Writes require a verified Farcaster Quick Auth JWT. Header/body FID and
    // unsigned walletAddress are no longer trusted.
    // Farcaster Quick Auth JWT, or a SIWE wallet session cookie (wallet-only users,
    // keyed by their canonical pseudo-FID).
    const identity = await getVerifiedIdentity(request)
    userFid = identity?.fid ?? null
    if (!userFid) {
      const hasBearer = (request.headers.get("authorization") || "").startsWith("Bearer ")
      const hasWalletHeader = !!request.headers.get("x-wallet-session")
      const hasWalletCookie = request.cookies.has("bt_wallet_session")
      const code = hasBearer
        ? "QUICK_AUTH_INVALID"
        : hasWalletHeader || hasWalletCookie
          ? "WALLET_SESSION_INVALID"
          : "NO_SESSION"
      console.warn("[auth/points] 401", {
        code,
        host: request.headers.get("x-forwarded-host") || request.headers.get("host"),
        hasBearer,
        hasWalletHeader,
        hasWalletCookie,
        ua: (request.headers.get("user-agent") || "").slice(0, 120),
        activityType: typeof body?.activityType === "string" ? body.activityType : undefined,
      })
      return NextResponse.json(
        {
          error: "Authentication required",
          code,
          hint: code === "NO_SESSION" ? "Sign in with your wallet or open in Farcaster" : "Session expired or invalid; sign in again",
        },
        { status: 401 },
      )
    }

    // Wallet rows that were linked into another account (shared wallet) are not
    // primary: credit the primary user_profiles row instead.
    if (identity?.kind === "wallet") {
      try {
        const { supabase } = await import("@/lib/database")
        const { data: row } = await supabase
          .from("user_profiles")
          .select("fid, is_primary, linked_fid")
          .eq("fid", userFid)
          .maybeSingle()
        if (row && row.is_primary === false && row.linked_fid) {
          const { data: primary } = await supabase
            .from("user_profiles")
            .select("fid")
            .eq("fid", row.linked_fid)
            .maybeSingle()
          if (primary?.fid) userFid = primary.fid
        }
      } catch (e) {
        console.warn("[auth/points] primary-row lookup failed; using session fid", e)
      }
    }

    const { activityType, metadata = {} } = body

    if (!activityType) {
      return NextResponse.json({ error: "Activity type required", code: "MISSING_ACTIVITY_TYPE" }, { status: 400 })
    }


    // Forward to main points system with proper URL construction
    const baseUrl = internalOrigin(request.nextUrl)
    const pointsUrl = `${baseUrl}/api/points-system`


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


    if (!response.ok) {
      console.error(`Points system POST error: ${response.status} ${response.statusText}`)
      const errorText = await response.text()
      console.error(`Error response: ${errorText}`)
      let upstream: any = null
      try { upstream = JSON.parse(errorText) } catch { /* not json */ }
      return NextResponse.json(
        {
          error: upstream?.error || "Points system error",
          code: response.status === 429 ? "RATE_LIMITED" : response.status >= 500 ? "POINTS_SYSTEM_ERROR" : "POINTS_REJECTED",
          ...(upstream?.rateLimited ? { rateLimited: true } : {}),
        },
        { status: response.status },
      )
    }

    const result = await response.json()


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
    const __jb142 = await parseJsonBody(request)
    if (!__jb142.ok) return badJsonResponse()
    const body = __jb142.data

    // ENHANCED: Support multiple authentication methods
    let userFid: number | null = null

    // Writes require a verified Farcaster Quick Auth JWT. Header/body FID and
    // unsigned walletAddress are no longer trusted.
    // Farcaster Quick Auth JWT, or a SIWE wallet session cookie (wallet-only users,
    // keyed by their canonical pseudo-FID).
    const identity = await getVerifiedIdentity(request)
    userFid = identity?.fid ?? null
    if (!userFid) {
      const hasBearer = (request.headers.get("authorization") || "").startsWith("Bearer ")
      const hasWalletHeader = !!request.headers.get("x-wallet-session")
      const hasWalletCookie = request.cookies.has("bt_wallet_session")
      const code = hasBearer
        ? "QUICK_AUTH_INVALID"
        : hasWalletHeader || hasWalletCookie
          ? "WALLET_SESSION_INVALID"
          : "NO_SESSION"
      console.warn("[auth/points] 401", {
        code,
        host: request.headers.get("x-forwarded-host") || request.headers.get("host"),
        hasBearer,
        hasWalletHeader,
        hasWalletCookie,
        ua: (request.headers.get("user-agent") || "").slice(0, 120),
        activityType: typeof body?.activityType === "string" ? body.activityType : undefined,
      })
      return NextResponse.json(
        {
          error: "Authentication required",
          code,
          hint: code === "NO_SESSION" ? "Sign in with your wallet or open in Farcaster" : "Session expired or invalid; sign in again",
        },
        { status: 401 },
      )
    }

    // Wallet rows that were linked into another account (shared wallet) are not
    // primary: credit the primary user_profiles row instead.
    if (identity?.kind === "wallet") {
      try {
        const { supabase } = await import("@/lib/database")
        const { data: row } = await supabase
          .from("user_profiles")
          .select("fid, is_primary, linked_fid")
          .eq("fid", userFid)
          .maybeSingle()
        if (row && row.is_primary === false && row.linked_fid) {
          const { data: primary } = await supabase
            .from("user_profiles")
            .select("fid")
            .eq("fid", row.linked_fid)
            .maybeSingle()
          if (primary?.fid) userFid = primary.fid
        }
      } catch (e) {
        console.warn("[auth/points] primary-row lookup failed; using session fid", e)
      }
    }

    // Handle claim completion update
    if (body.claimCompleted && body.pointsUsed) {

      // Forward to main points system
      const baseUrl = internalOrigin(request.nextUrl)
      const pointsUrl = `${baseUrl}/api/points-system`

      const response = await fetch(pointsUrl, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...internalAuthHeaders(),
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
        let upstream: any = null
      try { upstream = JSON.parse(errorText) } catch { /* not json */ }
      return NextResponse.json(
        {
          error: upstream?.error || "Points system error",
          code: response.status === 429 ? "RATE_LIMITED" : response.status >= 500 ? "POINTS_SYSTEM_ERROR" : "POINTS_REJECTED",
          ...(upstream?.rateLimited ? { rateLimited: true } : {}),
        },
        { status: response.status },
      )
      }

      const result = await response.json()

      return NextResponse.json(result)
    }

    // Handle Base App profile update
    if (body.baseAppProfile) {
      
      const baseUrl = internalOrigin(request.nextUrl)
      const pointsUrl = `${baseUrl}/api/points-system`

      const response = await fetch(pointsUrl, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...internalAuthHeaders(),
        },
        body: JSON.stringify({
          fid: userFid,
          baseAppProfile: body.baseAppProfile,
        }),
      })

      if (!response.ok) {
        console.error(`Points system PATCH error: ${response.status} ${response.statusText}`)
        const errorText = await response.text().catch(() => "")
        let upstream: any = null
      try { upstream = JSON.parse(errorText) } catch { /* not json */ }
      return NextResponse.json(
        {
          error: upstream?.error || "Points system error",
          code: response.status === 429 ? "RATE_LIMITED" : response.status >= 500 ? "POINTS_SYSTEM_ERROR" : "POINTS_REJECTED",
          ...(upstream?.rateLimited ? { rateLimited: true } : {}),
        },
        { status: response.status },
      )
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
