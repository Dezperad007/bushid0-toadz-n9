import { NextResponse, type NextRequest } from "next/server"
import { getTotalFids, getFidsPage, getPointsBatch } from "@/lib/onchain"

export const dynamic = "force-dynamic"

interface LeaderboardUser {
  fid: number
  points: number
  rank: number
  username?: string
  displayName?: string
  pfpUrl?: string
  custodyAddress?: string
  lastActive?: string
}

interface LeaderboardResponse {
  users: LeaderboardUser[]
  totalUsers: number
  lastUpdated: string
  source: string
  pagination: {
    currentPage: number
    totalPages: number
    hasNextPage: boolean
    hasPreviousPage: boolean
  }
}

async function enrichFarcaster(fid: number) {
  try {
    if (process.env.NEYNAR_API_KEY) {
      const r = await fetch(`https://api.neynar.com/v2/farcaster/user/bulk?fids=${fid}`, {
        headers: { accept: "application/json", api_key: process.env.NEYNAR_API_KEY },
        cache: "no-store",
      })
      if (r.ok) {
        const j = await r.json()
        const u = j.users?.[0]
        if (u) {
          return {
            username: u.username as string | undefined,
            displayName: (u.display_name || u.username) as string | undefined,
            pfpUrl: u.pfp_url as string | undefined,
            custodyAddress: u.custody_address as string | undefined,
          }
        }
      }
    }

    const hr = await fetch(`https://api.farcaster.xyz/fc/user-by-fid?fid=${fid}`, { cache: "no-store" })
    if (hr.ok) {
      const j = await hr.json()
      const u = j?.result?.user
      if (u) {
        return {
          username: u.username as string | undefined,
          displayName: (u.displayName || u.username) as string | undefined,
          pfpUrl: u.pfp?.url as string | undefined,
          custodyAddress: u.custodyAddress as string | undefined,
        }
      }
    }
  } catch (e) {
    console.warn("enrich error", e)
  }
  return {}
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10))
    const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get("limit") || "50", 10)))
    const offset = (page - 1) * limit

    const total = await getTotalFids()
    if (total === 0) {
      return NextResponse.json<LeaderboardResponse>({
        users: [],
        totalUsers: 0,
        lastUpdated: new Date().toISOString(),
        source: "onchain-empty",
        pagination: { currentPage: page, totalPages: 0, hasNextPage: false, hasPreviousPage: false },
      })
    }

    // Pull a page of FIDs from chain, then fetch their points
    const fids = await getFidsPage(offset, limit)
    const pts = await getPointsBatch(fids)

    const base = fids.map((fid, i) => ({ fid, points: pts[i] || 0 }))

    // Sort descending by points, then stabilize by fid
    base.sort((a, b) => b.points - a.points || a.fid - b.fid)

    // Enrich each (optional)
    const enriched = await Promise.all(
      base.map(async (u, i) => {
        const e = await enrichFarcaster(u.fid)
        return {
          fid: u.fid,
          points: u.points,
          rank: offset + i + 1,
          ...e,
        } as LeaderboardUser
      }),
    )

    return NextResponse.json<LeaderboardResponse>(
      enriched.length
        ? {
            users: enriched,
            totalUsers: total,
            lastUpdated: new Date().toISOString(),
            source: "onchain-base",
            pagination: {
              currentPage: page,
              totalPages: Math.ceil(total / limit),
              hasNextPage: offset + limit < total,
              hasPreviousPage: page > 1,
            },
          }
        : {
            users: [],
            totalUsers: total,
            lastUpdated: new Date().toISOString(),
            source: "onchain-base",
            pagination: {
              currentPage: page,
              totalPages: Math.ceil(total / limit),
              hasNextPage: offset + limit < total,
              hasPreviousPage: page > 1,
            },
          },
      {
        headers: {
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      },
    )
  } catch (error) {
    if (error instanceof Error && error.message.includes("TOAD_POINTS_ADDRESS not set")) {
      // On-chain points contract not configured: empty board, not a server error.
      return NextResponse.json<LeaderboardResponse>({
        users: [],
        totalUsers: 0,
        lastUpdated: new Date().toISOString(),
        source: "onchain-not-configured",
        pagination: { currentPage: 1, totalPages: 0, hasNextPage: false, hasPreviousPage: false },
      })
    }
    console.error("onchain leaderboard error:", error)
    return NextResponse.json<LeaderboardResponse>(
      {
        users: [],
        totalUsers: 0,
        lastUpdated: new Date().toISOString(),
        source: "onchain-error",
        pagination: { currentPage: 1, totalPages: 0, hasNextPage: false, hasPreviousPage: false },
      },
      { status: 500 },
    )
  }
}
