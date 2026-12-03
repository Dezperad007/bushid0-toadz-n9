import { after, type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { isInternalRequest } from "@/lib/internal-auth"
import { getVerifiedIdentity } from "@/lib/verified-identity"
import { toPublicLeaderboardRow } from "@/lib/leaderboard-privacy"
import { getLeaderboardTotals, type LeaderboardTotals } from "@/lib/leaderboard-totals"
import { parseLeaderboardSearch, searchOrFilter } from "@/lib/leaderboard-search"
import { baseAppProfileService } from "@/lib/base-app-profile"
import { serviceRoleKey } from "@/lib/supabase-service-key"

// Force dynamic rendering for this route
export const dynamic = "force-dynamic"

// Initialize Supabase client for persistent storage
const supabase = createClient(process.env.SUPABASE_URL!, serviceRoleKey())

/**
 * One-time reset line (90 days before 2026-09-11). Profiles with no activity since this date are
 * hidden from the board; anyone active on or after it stays permanently. This is NOT a rolling window.
 */
const LEADERBOARD_RESET_CUTOFF = "2026-06-13T00:00:00.000Z"

interface LeaderboardUser {
  fid: number
  username: string
  displayName: string
  pfpUrl?: string
  points: number
  transactions: number
  items: number
  tobyHoldings: number
  rank: number
  lastActive: string
  claimedTokens: number
  /** Public claim count ("Drips"); same source as claimedTokens (user_profiles.claimed_tokens). */
  dripCount?: number
  streakDays: number
  gamesPlayed: number
  activities: number
  totalScore: number
  highScore: number
  treasuresFound: number
  timePlayedMinutes: number
  walletAddress?: string
  custodyAddress?: string
  isCurrentUser?: boolean
}

interface LeaderboardResponse {
  users: LeaderboardUser[]
  totalUsers: number
  /** Rows matching the current search (equals totalUsers when there is no search). */
  totalMatches?: number
  /** Board-wide totals across all profiles (not just this page). */
  totals?: LeaderboardTotals
  lastUpdated: string
  source: string
  pagination: {
    currentPage: number
    totalPages: number
    hasNextPage: boolean
    hasPreviousPage: boolean
  }
}

// LIVE Farcaster user data fetching with multiple sources
async function fetchLiveFarcasterUserData(
  fid: number,
): Promise<{ username?: string; displayName?: string; pfpUrl?: string; custodyAddress?: string } | null> {
  try {

    // Method 1: Try Neynar API first (most reliable)
    if (process.env.NEYNAR_API_KEY) {
      try {
        const response = await fetch(`https://api.neynar.com/v2/farcaster/user/bulk?fids=${fid}`, {
          headers: {
            accept: "application/json",
            api_key: process.env.NEYNAR_API_KEY,
          },
          next: { revalidate: 0 }, // No caching for live data
        })

        if (response.ok) {
          const data = await response.json()
          const user = data.users?.[0]

          if (user) {
            return {
              username: user.username,
              displayName: user.display_name || user.username,
              pfpUrl: user.pfp_url,
              custodyAddress: user.custody_address,
            }
          }
        }
      } catch (neynarError) {
        console.warn(`Neynar API failed for FID ${fid}:`, neynarError)
      }
    }

    // Method 2: Try Farcaster Hub API
    try {
      const hubResponse = await fetch(`https://api.farcaster.xyz/fc/user-by-fid?fid=${fid}`, {
        next: { revalidate: 0 },
      })

      if (hubResponse.ok) {
        const userData = await hubResponse.json()
        if (userData.result?.user) {
          const user = userData.result.user
          return {
            username: user.username,
            displayName: user.displayName || user.username,
            pfpUrl: user.pfp?.url,
            custodyAddress: user.custodyAddress,
          }
        }
      }
    } catch (hubError) {
      console.warn(`Hub API failed for FID ${fid}:`, hubError)
    }

    return null
  } catch (error) {
    console.error(`❌ Error fetching LIVE Farcaster data for FID ${fid}:`, error)
    return null
  }
}

async function batchFetchFarcasterUsers(fids: number[]): Promise<Map<number, any>> {
  const profileMap = new Map()

  if (fids.length === 0) return profileMap

  try {

    // Method 1: Try Neynar bulk endpoint (best option)
    if (process.env.NEYNAR_API_KEY) {
      try {
        const fidsParam = fids.join(',')
        const response = await fetch(
          `https://api.neynar.com/v2/farcaster/user/bulk?fids=${fidsParam}`,
          {
            headers: {
              'accept': 'application/json',
              'api_key': process.env.NEYNAR_API_KEY
            },
            next: { revalidate: 300 } // Cache for 5 minutes
          }
        )

        if (response.ok) {
          const data = await response.json()
          if (data.users) {
            data.users.forEach((user: any) => {
              profileMap.set(user.fid, {
                username: user.username,
                displayName: user.display_name || user.username,
                pfpUrl: user.pfp_url,
                custodyAddress: user.custody_address
              })
            })
            return profileMap
          }
        } else {
          console.warn(`Neynar bulk API failed with status ${response.status}`)
        }
      } catch (error) {
        console.warn('Neynar bulk API error:', error)
      }
    }

  } catch (error) {
    console.error('Error in batch fetch:', error)
  }

  return profileMap
}

async function enrichUserDataLive(users: any[], currentFid: number | null = null, currentWallet: string | null = null): Promise<LeaderboardUser[]> {
  const enrichedUsers: LeaderboardUser[] = []
  const profileCacheWrites: { id: string | number; data: Record<string, unknown> }[] = []


  // Separate users by type
  const farcasterUsers = users.filter(user => user.fid && user.fid > 0)
  const walletUsers = users.filter(user => !user.fid && user.wallet_address)

  // The three profile lookups are independent: run them together, each capped so
  // one slow upstream (Neynar, Base profiles) can't stall the whole board.
  const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
    Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))])

  const allWalletAddresses = [...new Set(users.map((u) => u.wallet_address?.toLowerCase()).filter(Boolean) as string[])]
  const walletAddresses = [
    ...new Set(walletUsers.map((user) => user.wallet_address?.toLowerCase()).filter(Boolean) as string[]),
  ]

  const [farcasterProfiles, baseAppProfiles, customRows] = await Promise.all([
    farcasterUsers.length > 0
      ? withTimeout(batchFetchFarcasterUsers(farcasterUsers.map((u) => u.fid)), 2500, new Map())
      : Promise.resolve(new Map()),
    walletAddresses.length > 0
      ? withTimeout(baseAppProfileService.batchFetchProfiles(walletAddresses), 2000, new Map() as any)
      : Promise.resolve(new Map() as any),
    allWalletAddresses.length > 0
      ? withTimeout(
          (async () => {
            const { data } = await supabase
              .from("user_profiles")
              .select("wallet_address, custom_display_name, custom_pfp_url")
              .not("custom_display_name", "is", null)
              .in("wallet_address", [
                ...new Set([...allWalletAddresses, ...(users.map((u) => u.wallet_address).filter(Boolean) as string[])]),
              ])
            return data ?? []
          })(),
          2500,
          [] as any[],
        )
      : Promise.resolve([] as any[]),
  ])

  // Custom profile may be stored under a different FID; keyed by wallet (lower-case).
  const customProfilesByWallet = new Map<string, { custom_display_name?: string; custom_pfp_url?: string }>()
  for (const profile of customRows) {
    const lowerAddr = profile.wallet_address?.toLowerCase()
    if (lowerAddr && allWalletAddresses.includes(lowerAddr)) {
      customProfilesByWallet.set(lowerAddr, {
        custom_display_name: profile.custom_display_name,
        custom_pfp_url: profile.custom_pfp_url,
      })
    }
  }

  // Process all users (no batching needed now)
  for (let i = 0; i < users.length; i++) {
    const user = users[i]

    try {
      let enrichedData = {
        username: user.username || `user${user.fid || 'wallet'}`,
        displayName: user.display_name || `Toad User ${user.fid || 'Wallet'}`,
        pfpUrl: user.pfp_url,
        custodyAddress: user.custody_address
      }

      // For Farcaster users, use batch fetched data
      // BUT respect custom_display_name/custom_pfp_url if user has set them
      if (user.fid && user.fid > 0) {
        const farcasterData = farcasterProfiles.get(user.fid)
        if (farcasterData) {
          enrichedData = { ...enrichedData, ...farcasterData }
        }
      }
      
      // ALWAYS check for custom profile data (for both Farcaster and wallet users)
      // Custom profile takes priority over any external source
      // First check the user's own row, then check by wallet address (handles FID mismatch)
      let customDisplayName = user.custom_display_name
      let customPfpUrl = user.custom_pfp_url
      
      // If no custom profile on this row, check by wallet address (may be stored with different FID)
      if ((!customDisplayName && !customPfpUrl) && user.wallet_address) {
        const walletCustom = customProfilesByWallet.get(user.wallet_address.toLowerCase())
        if (walletCustom) {
          customDisplayName = walletCustom.custom_display_name
          customPfpUrl = walletCustom.custom_pfp_url
        }
      }
      
      if (customDisplayName) {
        enrichedData.displayName = customDisplayName
      }
      if (customPfpUrl) {
        enrichedData.pfpUrl = customPfpUrl
      }
      
      // Refresh the cached Farcaster fields (never custom ones), only when something changed.
      // Queued and written after the response is built: 50 awaited writes per cold load
      // were most of the leaderboard's latency, and unchanged rows needed no write at all.
      if (user.fid && user.fid > 0) {
        const farcasterData = farcasterProfiles.get(user.fid)
        if (farcasterData) {
          const updateData: Record<string, unknown> = {}
          if (farcasterData.username && farcasterData.username !== user.username) updateData.username = farcasterData.username
          if (farcasterData.custodyAddress && farcasterData.custodyAddress !== user.custody_address) updateData.custody_address = farcasterData.custodyAddress
          if (!user.custom_display_name && farcasterData.displayName && farcasterData.displayName !== user.display_name) updateData.display_name = farcasterData.displayName
          if (!user.custom_pfp_url && farcasterData.pfpUrl && farcasterData.pfpUrl !== user.pfp_url) updateData.pfp_url = farcasterData.pfpUrl
          if (Object.keys(updateData).length > 0 && user.id) {
            updateData.updated_at = new Date().toISOString()
            profileCacheWrites.push({ id: user.id, data: updateData })
          }
        }
      }
      // For wallet users (non-Farcaster), use Base App profile data as base
      // Custom profile is already applied above and takes priority
      if ((!user.fid || user.fid < 0) && user.wallet_address) {
        const walletLower = user.wallet_address.toLowerCase()
        const baseProfile = baseAppProfiles.get(walletLower) || baseAppProfiles.get(user.wallet_address)
        if (baseProfile && !user.custom_display_name && !user.custom_pfp_url) {
          // Only use Base App profile if no custom profile is set
          enrichedData = {
            username: baseProfile.username || enrichedData.username,
            displayName: baseProfile.displayName || baseProfile.username || enrichedData.displayName,
            pfpUrl: baseProfile.pfpUrl || enrichedData.pfpUrl,
            custodyAddress: user.wallet_address
          }
        }
      }

      const enrichedUser: LeaderboardUser = {
        fid: user.fid || 0,
        username: enrichedData.username,
        displayName: enrichedData.displayName,
        pfpUrl: enrichedData.pfpUrl,
        points: user.total_points || 0,
        transactions: 0,
        items: user.items_collected || 0,
        tobyHoldings: 0,
        rank: i + 1,
        lastActive: user.last_activity || user.last_seen || new Date().toISOString(),
        claimedTokens: user.claimed_tokens || 0,
        dripCount: user.claimed_tokens || 0,
        streakDays: user.streak_days || 0,
        gamesPlayed: user.games_played || 0,
        activities: 0,
        totalScore: user.total_score || 0,
        highScore: user.high_score || 0,
        treasuresFound: user.treasures_found || 0,
        timePlayedMinutes: user.time_played_minutes || 0,
        walletAddress: user.wallet_address,
        custodyAddress: enrichedData.custodyAddress,
        isCurrentUser: (currentFid && user.fid === currentFid) ||
          (currentWallet && user.wallet_address?.toLowerCase() === currentWallet) ||
          (currentWallet && enrichedData.custodyAddress?.toLowerCase() === currentWallet) ||
          false
      }

      enrichedUsers.push(enrichedUser)
    } catch (error) {
      console.error(`Failed to enrich user ${user.fid || user.wallet_address}:`, error)
      // Use database data as fallback - still prioritize custom profile
      enrichedUsers.push({
        fid: user.fid || 0,
        username: user.username || `user${user.fid || 'wallet'}`,
        displayName: user.custom_display_name || user.display_name || `Toad User`,
        pfpUrl: user.custom_pfp_url || user.pfp_url,
        points: user.total_points || 0,
        transactions: 0,
        items: user.items_collected || 0,
        tobyHoldings: 0,
        rank: i + 1,
        lastActive: user.last_activity || new Date().toISOString(),
        claimedTokens: user.claimed_tokens || 0,
        dripCount: user.claimed_tokens || 0,
        streakDays: user.streak_days || 0,
        gamesPlayed: user.games_played || 0,
        activities: 0,
        totalScore: user.total_score || 0,
        highScore: user.high_score || 0,
        treasuresFound: user.treasures_found || 0,
        timePlayedMinutes: user.time_played_minutes || 0,
        walletAddress: user.wallet_address,
        isCurrentUser: (currentFid && user.fid === currentFid) ||
          (currentWallet && user.wallet_address?.toLowerCase() === currentWallet) ||
          false
      })
    }
  }

  if (profileCacheWrites.length > 0) {
    // Runs after the response is sent (next/server after); a failed cache refresh
    // must not fail or slow the board. Outside a request scope, just fire it.
    const flush = () =>
      Promise.allSettled(profileCacheWrites.map((w) => supabase.from("user_profiles").update(w.data).eq("id", w.id)))
    try {
      after(flush)
    } catch {
      void flush()
    }
  }
  return enrichedUsers
}

let leaderboardViewCache: { ok: boolean; at: number } | null = null
/** True once the leaderboard_entries view (migration 20261030b) exists. Cached for 5 minutes. */
async function hasLeaderboardView(): Promise<boolean> {
  if (leaderboardViewCache && Date.now() - leaderboardViewCache.at < 300_000) return leaderboardViewCache.ok
  const { error } = await supabase.from("leaderboard_entries").select("fid", { head: true, count: "exact" }).limit(1)
  leaderboardViewCache = { ok: !error, at: Date.now() }
  return !error
}

// Warm-instance cache: repeat loads within 60s skip Supabase + profile enrichment.
const LB_CACHE_TTL_MS = 60_000
const lbCache = new Map<string, { at: number; body: any; status: number; headers: Record<string, string> }>()

export async function GET(request: NextRequest): Promise<NextResponse<LeaderboardResponse>> {
  const u = new URL(request.url)
  // Only anonymous public pages are shared through the warm-instance cache; a
  // personal (?me=1) or trusted in-process response must never be served to others.
  if (u.searchParams.get("me") === "1" || isInternalRequest(request)) return computeLeaderboard(request)
  for (const k of ["currentFid", "currentWallet"]) u.searchParams.delete(k)
  const key = [...u.searchParams.entries()].sort().map(([k, v]) => `${k}=${v}`).join("&")
  const hit = lbCache.get(key)
  if (hit && Date.now() - hit.at < LB_CACHE_TTL_MS) {
    return NextResponse.json(hit.body, { status: hit.status, headers: { ...hit.headers, "X-Leaderboard-Cache": "HIT" } })
  }
  const res = await computeLeaderboard(request)
  if (res.status === 200) {
    const body = await res.clone().json()
    if (lbCache.size > 500) lbCache.clear()
    lbCache.set(key, { at: Date.now(), body, status: 200, headers: Object.fromEntries(res.headers.entries()) })
  }
  res.headers.set("X-Leaderboard-Cache", "MISS")
  return res
}

async function computeLeaderboard(request: NextRequest): Promise<NextResponse<LeaderboardResponse>> {
  try {
    const { searchParams } = new URL(request.url)
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1") || 1)
    const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get("limit") || "50") || 50))
    const search = searchParams.get("search") || ""
    // Who "me" is. Never taken from query params on public calls: a currentFid/currentWallet
    // param would otherwise link any wallet to its row. Trusted in-process server calls
    // (internal secret, e.g. the toad agent for its verified wallet) may pass them.
    const trusted = isInternalRequest(request)
    const meOnly = searchParams.get("me") === "1"
    let currentFid: number | null = null
    let currentWallet: string | null = null
    if (trusted) {
      currentFid = searchParams.get("currentFid") ? Number(searchParams.get("currentFid")) : null
      currentWallet = searchParams.get("currentWallet")?.toLowerCase() || null
    } else if (meOnly) {
      const identity = await getVerifiedIdentity(request)
      if (!identity) {
        return NextResponse.json({ error: "Authentication required" } as any, {
          status: 401,
          headers: { "Cache-Control": "no-store" },
        })
      }
      if (identity.kind === "farcaster") currentFid = identity.fid
      else currentWallet = identity.wallet.toLowerCase()
    }


    const activeSince = LEADERBOARD_RESET_CUTOFF

    // One row per primary profile (shared-wallet fids combined) once migration 20261030b is applied;
    // falls back to raw user_profiles until then.
    const combined = await hasLeaderboardView()
    const table = combined ? "leaderboard_entries" : "user_profiles"
    const pointsCol = combined ? "display_points" : "total_points"
    const activityCol = combined ? "display_last_activity" : "last_activity"

    const parsedSearch = parseLeaderboardSearch(search)
    // Same filters for the page and its count, so pagination matches what the search found.
    const applyFilters = <Q extends { gte: any; eq: any; or: any }>(q: Q): Q => {
      let out = q.gte(activityCol, activeSince)
      if (parsedSearch?.kind === "fid") {
        out = combined ? out.or(`fid.eq.${parsedSearch.fid},linked_fids.cs.{${parsedSearch.fid}}`) : out.eq("fid", parsedSearch.fid)
      } else if (parsedSearch?.kind === "text") {
        out = out.or(searchOrFilter(parsedSearch.text))
      }
      return out
    }

    /** True board position of a row: rows ahead in the same order the board is sorted by. */
    const boardRank = async (row: any): Promise<number> => {
      const pts = Number(row[pointsCol] ?? row.total_points ?? 0) || 0
      const act = row[activityCol] ?? row.last_activity
      const fid = Number(row.fid) || 0
      const ahead = act
        ? `${pointsCol}.gt.${pts},and(${pointsCol}.eq.${pts},${activityCol}.gt."${act}"),and(${pointsCol}.eq.${pts},${activityCol}.eq."${act}",fid.lt.${fid})`
        : `${pointsCol}.gt.${pts}`
      const { count } = await supabase
        .from(table)
        .select("*", { count: "exact", head: true })
        .gte(activityCol, activeSince)
        .or(ahead)
      return (count || 0) + 1
    }

    const startIndex = (page - 1) * limit
    // Ties keep a stable order (points, then most recent activity, then fid) so ranks
    // and pages never shuffle between loads; the pinned own rank uses the same order.
    const query = applyFilters(supabase.from(table).select("*") as any)
      .order(pointsCol, { ascending: false })
      .order(activityCol, { ascending: false, nullsFirst: false })
      .order("fid", { ascending: true })
      .range(startIndex, startIndex + limit - 1)

    // Page, active total, match count and board totals are independent: fetch together.
    const [pageResult, { count: totalCount }, matchCountResult, totals] = await Promise.all([
      query,
      supabase.from(table).select("*", { count: "exact", head: true }).gte(activityCol, activeSince),
      parsedSearch
        ? applyFilters(supabase.from(table).select("*", { count: "exact", head: true }) as any)
        : Promise.resolve(null),
      getLeaderboardTotals(supabase as any),
    ])
    const matchCount: number = parsedSearch ? ((matchCountResult as any)?.count ?? 0) : (totalCount ?? 0)
    const { data: rawUsers, error } = pageResult as { data: any[] | null; error: any }
    // Present combined points as total_points so enrichment/sorting stays unchanged.
    const users = combined
      ? (rawUsers || []).map((u: any) => ({ ...u, total_points: u.display_points ?? u.total_points, last_activity: u.display_last_activity ?? u.last_activity }))
      : rawUsers

    if (error) {
      console.error("🏆 Supabase query error:", error)
      return NextResponse.json(
        {
          error: "Failed to fetch leaderboard from database",
          users: [],
          totalUsers: 0,
          lastUpdated: new Date().toISOString(),
          source: "supabase-error",
          pagination: {
            currentPage: page,
            totalPages: 0,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        },
        { status: 500 },
      )
    }

    if (!users || users.length === 0) {
      return NextResponse.json({
        users: [],
        totalUsers: 0,
        lastUpdated: new Date().toISOString(),
        source: "supabase-empty",
        pagination: {
          currentPage: page,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })
    }


    // Fetch current user's position if they're not in the results
    let currentUserData = null
    const normalizedCurrentWallet = currentWallet?.toLowerCase()
    const isCurrentUserInResults = users.some(u => 
      (currentFid && u.fid === currentFid) || 
      (normalizedCurrentWallet && u.wallet_address?.toLowerCase() === normalizedCurrentWallet)
    )
    
    if (!isCurrentUserInResults && (currentFid || normalizedCurrentWallet)) {
      // Fetch current user's data separately
      let userQuery = supabase.from(table).select("*")
      
      if (currentFid) {
        // A linked (secondary) fid resolves to its primary's combined row.
        userQuery = combined ? userQuery.or(`fid.eq.${currentFid},linked_fids.cs.{${currentFid}}`) : userQuery.eq("fid", currentFid)
      } else if (normalizedCurrentWallet) {
        userQuery = userQuery.ilike("wallet_address", normalizedCurrentWallet)
      }
      
      const { data: currentUser } = await userQuery.maybeSingle()
      
      if (currentUser) {
        // Get their rank by counting users with more points
        if (combined) currentUser.total_points = currentUser.display_points ?? currentUser.total_points
        const rank = await boardRank(currentUser)
        
        // Lookup custom profile by wallet address
        let customDisplayName = currentUser.custom_display_name
        let customPfpUrl = currentUser.custom_pfp_url
        
        if (!customDisplayName && normalizedCurrentWallet) {
          const { data: customProfile } = await supabase
            .from("user_profiles")
            .select("custom_display_name, custom_pfp_url")
            .ilike("wallet_address", normalizedCurrentWallet)
            .not("custom_display_name", "is", null)
            .maybeSingle()
          
          if (customProfile) {
            customDisplayName = customProfile.custom_display_name
            customPfpUrl = customProfile.custom_pfp_url
          }
        }
        
        currentUserData = {
          fid: currentUser.fid || 0,
          username: currentUser.username || `@${normalizedCurrentWallet?.slice(0, 8) || 'user'}`,
          displayName: customDisplayName || currentUser.display_name || 'Toad User',
          pfpUrl: customPfpUrl || currentUser.pfp_url || null,
          points: currentUser.total_points || 0,
          transactions: 0,
          items: currentUser.items_collected || 0,
          tobyHoldings: 0,
          rank,
          lastActive: currentUser.last_activity || currentUser.last_seen || new Date().toISOString(),
          claimedTokens: currentUser.claimed_tokens || 0,
          dripCount: currentUser.claimed_tokens || 0,
          walletAddress: currentUser.wallet_address || normalizedCurrentWallet,
          availablePoints: currentUser.available_points || 0,
          streakDays: currentUser.streak_days || 0,
          treasuresFound: currentUser.treasures_found || 0,
          custodyAddress: currentUser.custody_address || currentUser.wallet_address,
          isCurrentUser: true,
        }
      }
    }

    // Enrich with LIVE Farcaster data
    const enrichedUsers = await enrichUserDataLive(users, currentFid, currentWallet)

    // Keep the database order (points, recent activity, fid). Unfiltered pages rank by
    // position; search results show each toad's real board rank, not 1..n of the matches.
    const searchRanks = parsedSearch
      ? await Promise.all(users.map((u: any) => boardRank(u).catch(() => null)))
      : null
    const finalSortedUsers = enrichedUsers.map((user, index) => ({
      ...user,
      rank: searchRanks?.[index] ?? startIndex + index + 1,
    }))

    // The caller's own verified row keeps its private fields; everyone else's is public-only.
    const ownRow = finalSortedUsers.find((u) => u.isCurrentUser) ?? currentUserData
    if (meOnly && !trusted) {
      return NextResponse.json({ currentUser: ownRow ?? null } as any, {
        headers: { "Cache-Control": "private, no-store" },
      })
    }

    const response: LeaderboardResponse & { currentUser?: any } = {
      users: trusted ? finalSortedUsers : (finalSortedUsers.map((u) => toPublicLeaderboardRow(u)) as LeaderboardUser[]),
      totalUsers: totalCount || 0,
      totalMatches: matchCount,
      totals,
      lastUpdated: new Date().toISOString(),
      source: "supabase-live-enriched",
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(matchCount / limit),
        hasNextPage: startIndex + limit < matchCount,
        hasPreviousPage: page > 1,
      },
      currentUser: trusted ? currentUserData : null,
    }


    // Anonymous pages are identical for everyone: let the CDN serve them for 30s.
    const personal = trusted
    return NextResponse.json(response, {
      headers: personal
        ? { "Cache-Control": "no-cache, no-store, must-revalidate", Pragma: "no-cache", Expires: "0" }
        : { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" },
    })
  } catch (error) {
    console.error("🏆 Leaderboard error:", error)
    return NextResponse.json(
      {
        error: "Failed to fetch leaderboard",
        details: error instanceof Error ? error.message : "Unknown error",
        users: [],
        totalUsers: 0,
        lastUpdated: new Date().toISOString(),
        source: "error-fallback",
        pagination: {
          currentPage: 1,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      },
      { status: 500 },
    )
  }
}

// Database stats endpoint
export async function DELETE(request: NextRequest) {
  // Whole-table stats scan with the service key: operators only.
  if (!isInternalRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  try {

    // Get comprehensive stats from Supabase
    const [usersResult, activitiesResult, claimsResult] = await Promise.all([
      supabase.from("user_profiles").select("*", { count: "exact" }),
      supabase.from("user_activities").select("*", { count: "exact" }),
      supabase.from("token_claims").select("*", { count: "exact" }),
    ])

    const totalUsers = usersResult.count || 0
    const totalActivities = activitiesResult.count || 0
    const totalClaims = claimsResult.count || 0

    // Calculate active users (last 24 hours)
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { count: activeUsers } = await supabase
      .from("user_profiles")
      .select("*", { count: "exact", head: true })
      .gte("last_seen", dayAgo)

    // Calculate total points and tokens
    const { data: pointsData } = await supabase.from("user_profiles").select("total_points, claimed_tokens")

    const totalPoints = pointsData?.reduce((sum, user) => sum + (user.total_points || 0), 0) || 0
    const totalTokensClaimed = pointsData?.reduce((sum, user) => sum + (user.claimed_tokens || 0), 0) || 0

    const stats = {
      supabase: {
        totalUsers,
        activeUsers: activeUsers || 0,
        totalActivities,
        totalClaims,
        totalPoints,
        totalTokensClaimed,
      },
      timestamp: new Date().toISOString(),
    }


    return NextResponse.json({
      success: true,
      message: "Supabase database statistics retrieved",
      stats,
      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error("Database stats error:", error)
    return NextResponse.json({ error: "Failed to get database stats" }, { status: 500 })
  }
}
