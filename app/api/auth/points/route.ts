import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { isClientAwardableActivity } from "@/lib/points-activity-policy"
import { type NextRequest, NextResponse } from "next/server"
import { resolvePointsFid } from "@/lib/canonical-points-fid"
import { internalOrigin } from "@/lib/internal-url"
import { callPointsSystem, clientStatusForUpstream, upstreamErrorCode } from "@/lib/points-system-call"
import { limitRoute } from "@/lib/route-rate-limit"

// Loaded lazily (like lib/database below) so this module never initializes the
// Supabase client at import/build time.
const loadPointsSystem = () => import("@/app/api/points-system/route")

export async function GET(request: NextRequest) {
  try {
    const limited = await limitRoute(request, "auth-points-get")
    if (limited) return limited

    const { searchParams } = new URL(request.url)
    const action = searchParams.get("action")

    // Private points, activity, cooldowns, and referral codes are only for the
    // authenticated self. Public names / points / ranks stay on /api/leaderboard.
    const resolved = await resolvePointsFid(request)
    let userFid: number | null = resolved?.fid ?? null
    if (!userFid) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }


    // Call the points-system handler in-process (see lib/points-system-call.ts:
    // an HTTP self-fetch is blocked by Deployment Protection on previews).
    const search: Record<string, string> = { fid: userFid.toString() }
    if (action) search.action = action
    const response = await callPointsSystem(await loadPointsSystem(), "GET", internalOrigin(request.nextUrl), { search })

    if (!response.ok) {
      console.error(`Points system GET error: ${response.status} ${response.statusText}`)
      const errorText = await response.text()
      console.error(`Error details: ${errorText}`)
      let upstream: any = null
      try { upstream = JSON.parse(errorText) } catch { /* not json */ }
      return NextResponse.json(
        {
          error: upstream?.error || "Points system error",
          code: upstreamErrorCode(response.status),
          ...(upstream?.rateLimited ? { rateLimited: true } : {}),
        },
        { status: clientStatusForUpstream(response.status) },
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
    const resolved = await resolvePointsFid(request)
    const identity = resolved?.identity ?? null
    userFid = resolved?.fid ?? null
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

    const { activityType, metadata = {} } = body

    if (!activityType) {
      return NextResponse.json({ error: "Activity type required", code: "MISSING_ACTIVITY_TYPE" }, { status: 400 })
    }
    // Clients may only request the repeatable, cooldown-guarded activities.
    if (!isClientAwardableActivity(activityType)) {
      return NextResponse.json({ error: "Unknown activity type", code: "INVALID_ACTIVITY_TYPE" }, { status: 400 })
    }


    // In-process call; the internal secret never leaves this function.
    const response = await callPointsSystem(await loadPointsSystem(), "POST", internalOrigin(request.nextUrl), {
      body: {
        fid: userFid,
        activityType,
        metadata,
        // Wallet sessions: record the signed-in wallet, not an unsigned body field.
        walletAddress: identity?.kind === "wallet" ? identity.wallet : body.walletAddress,
      },
    })

    if (!response.ok) {
      console.error(`Points system POST error: ${response.status} ${response.statusText}`)
      const errorText = await response.text()
      console.error(`Error response: ${errorText}`)
      let upstream: any = null
      try { upstream = JSON.parse(errorText) } catch { /* not json */ }
      return NextResponse.json(
        {
          error: upstream?.error || "Points system error",
          code: upstreamErrorCode(response.status),
          ...(upstream?.rateLimited ? { rateLimited: true } : {}),
        },
        { status: clientStatusForUpstream(response.status) },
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
    const resolved = await resolvePointsFid(request)
    userFid = resolved?.fid ?? null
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

    // Handle claim completion update
    if (body.claimCompleted && body.pointsUsed) {

      const response = await callPointsSystem(await loadPointsSystem(), "PATCH", internalOrigin(request.nextUrl), {
        body: {
          fid: userFid,
          pointsUsed: body.pointsUsed,
          tokensReceived: body.tokensReceived,
          transactionHash: body.transactionHash,
        },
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
          code: upstreamErrorCode(response.status),
          ...(upstream?.rateLimited ? { rateLimited: true } : {}),
        },
        { status: clientStatusForUpstream(response.status) },
      )
      }

      const result = await response.json()

      return NextResponse.json(result)
    }

    // Handle Base App profile update
    if (body.baseAppProfile) {
      const response = await callPointsSystem(await loadPointsSystem(), "PATCH", internalOrigin(request.nextUrl), {
        body: {
          fid: userFid,
          baseAppProfile: body.baseAppProfile,
        },
      })

      if (!response.ok) {
        console.error(`Points system PATCH error: ${response.status} ${response.statusText}`)
        const errorText = await response.text().catch(() => "")
        let upstream: any = null
      try { upstream = JSON.parse(errorText) } catch { /* not json */ }
      return NextResponse.json(
        {
          error: upstream?.error || "Points system error",
          code: upstreamErrorCode(response.status),
          ...(upstream?.rateLimited ? { rateLimited: true } : {}),
        },
        { status: clientStatusForUpstream(response.status) },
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
