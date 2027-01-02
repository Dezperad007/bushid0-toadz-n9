import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { pointsDatabase, supabase } from "@/lib/database"
import { escapeIlikeExact } from "@/lib/address-input"
import { resolvePointsFid } from "@/lib/canonical-points-fid"
import { limitRoute } from "@/lib/route-rate-limit"
import { rateLimit, sharedRateLimit } from "@/lib/rate-limit"
import { signGameSessionToken, verifyGameSessionToken } from "@/lib/game-session-token"
import {
  GAME_PLAY_RULES,
  clampPlayDelta,
  isCompletedRun,
  parseGameScore,
  pointsAfterDailyCap,
  pointsForRun,
  sessionAgeSeconds,
  validateRunPlausibility,
} from "@/lib/game-play-policy"

// Force dynamic rendering
export const dynamic = "force-dynamic"

interface GameStats {
  totalPlayers: number
  totalGames: number
  totalScore: number
  averageScore: number
  highScore: number
  totalPlayTime: number
  averagePlayTime: number
  topPlayers: Array<{
    fid: number
    username: string
    displayName: string
    pfpUrl?: string
    highScore: number
    gamesPlayed: number
    totalScore: number
    playTime: number
  }>
}

interface UserGameStats {
  fid: number
  username?: string
  displayName?: string
  pfpUrl?: string
  gamesPlayed: number
  totalScore: number
  highScore: number
  averageScore: number
  totalPlayTime: number
  averagePlayTime: number
  rank: number
  level: number
  achievements: string[]
  weeklyGames: number
  lastPlayed: string
}

type SessionMeta = {
  sessionId?: string
  status?: string
  startedAt?: string
  closedAt?: string
  rejectedReason?: string
}

function utcDayStartIso(now = Date.now()): string {
  const d = new Date(now)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString()
}

async function loadCaller(identity: { kind: "farcaster" | "wallet"; fid: number; wallet?: string }, fid: number) {
  let user = await pointsDatabase.getUser(fid)
  if (!user && identity.kind === "farcaster") {
    user = await pointsDatabase.getOrCreateUser(fid)
  }
  if (!user && identity.kind === "wallet" && identity.wallet) {
    user = await pointsDatabase.getOrCreateUser(fid, {
      username: `@${identity.wallet.slice(0, 8)}`,
      display_name: "Base User",
      wallet_address: identity.wallet,
    })
    if (user && !user.wallet_address) {
      await pointsDatabase.updateUserWallet(fid, identity.wallet)
      user.wallet_address = identity.wallet
    }
  }
  if (!user && identity.kind === "wallet") {
    const { data } = await supabase
      .from("user_profiles")
      .select("*")
      .ilike("wallet_address", escapeIlikeExact(identity.wallet || ""))
      .eq("fid", fid)
      .maybeSingle()
    user = data
  }
  return { fid, user }
}

async function rewardSnapshot(fid: number) {
  const dayStart = utcDayStartIso()
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { data } = await supabase
    .from("user_activities")
    .select("activity_type, points_earned, created_at")
    .eq("fid", fid)
    .in("activity_type", ["game_score"])
    .gte("created_at", dayStart)
  const today = data || []
  const pointsEarnedToday = today.reduce((sum, row) => sum + (Number(row.points_earned) || 0), 0)
  const gamesToday = today.length
  const gamesThisHour = today.filter((row) => row.created_at >= hourAgo).length
  return {
    pointsEarnedToday,
    pointsRemainingToday: Math.max(0, GAME_PLAY_RULES.dailyPointsCap - pointsEarnedToday),
    gamesToday,
    gamesRemainingToday: Math.max(0, GAME_PLAY_RULES.maxScoredGamesPerDay - gamesToday),
    gamesThisHour,
    dailyPointsCap: GAME_PLAY_RULES.dailyPointsCap,
    maxScoredGamesPerDay: GAME_PLAY_RULES.maxScoredGamesPerDay,
    maxScoredGamesPerHour: GAME_PLAY_RULES.maxScoredGamesPerHour,
  }
}

async function findOpenSession(fid: number) {
  const { data, error } = await supabase
    .from("user_activities")
    .select("id, metadata, created_at")
    .eq("fid", fid)
    .eq("activity_type", "game_session")
    .order("created_at", { ascending: false })
    .limit(8)
  if (error) throw error
  return (data || []).find((row) => (row.metadata as SessionMeta | null)?.status === "open") || null
}

async function closeSession(id: string, fid: number, metadata: SessionMeta, extra: SessionMeta = {}) {
  const closed = {
    ...metadata,
    ...extra,
    status: "closed",
    closedAt: new Date().toISOString(),
  }
  const { data, error } = await supabase
    .from("user_activities")
    .update({ metadata: closed })
    .eq("id", id)
    .eq("fid", fid)
    .filter("metadata->>status", "eq", "open")
    .select("id")
  if (error) throw error
  return !!(data && data.length > 0)
}

async function syncLeaderboard(user: {
  fid: number
  wallet_address?: string | null
  username?: string | null
  display_name?: string | null
  pfp_url?: string | null
  games_played?: number | null
  total_score?: number | null
  high_score?: number | null
  time_played_minutes?: number | null
  treasures_found?: number | null
  total_points?: number | null
  available_points?: number | null
  claimed_tokens?: number | null
  streak_days?: number | null
}) {
  await supabase.from("user_leaderboard").upsert(
    {
      fid: user.fid,
      wallet_address: user.wallet_address,
      username: user.username,
      display_name: user.display_name,
      pfp_url: user.pfp_url,
      games_played: user.games_played,
      total_score: user.total_score,
      high_score: user.high_score,
      time_played_minutes: user.time_played_minutes,
      treasures_found: user.treasures_found,
      total_points: user.total_points,
      available_points: user.available_points,
      claimed_tokens: user.claimed_tokens,
      streak_days: user.streak_days,
      last_active: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "fid" },
  )
}

function statsPayload(user: {
  total_score?: number | null
  high_score?: number | null
  games_played?: number | null
  time_played_minutes?: number | null
  time_played_seconds?: number | null
  treasures_found?: number | null
}) {
  return {
    score: user.total_score || 0,
    highScore: user.high_score || 0,
    gamesPlayed: user.games_played || 0,
    totalPlayTime: user.time_played_minutes || 0,
    totalPlaySeconds: user.time_played_seconds || 0,
    treasuresCollected: user.treasures_found || 0,
    averageScore: (user.games_played || 0) > 0 ? Math.round((user.total_score || 0) / user.games_played!) : 0,
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const fid = searchParams.get("fid")

    const allUsers = await pointsDatabase.getLeaderboard(1000)

    if (allUsers.length === 0) {
      return NextResponse.json({
        success: false,
        error: "No users found",
        stats: null,
      })
    }

    const gameUsers = allUsers.filter((user) => (user.games_played || 0) > 0)

    const globalStats: GameStats = {
      totalPlayers: gameUsers.length,
      totalGames: gameUsers.reduce((sum, user) => sum + (user.games_played || 0), 0),
      totalScore: gameUsers.reduce((sum, user) => sum + (user.total_score || 0), 0),
      averageScore: 0,
      highScore: Math.max(...gameUsers.map((user) => user.high_score || 0), 0),
      totalPlayTime: gameUsers.reduce((sum, user) => sum + (user.time_played_minutes || 0), 0),
      averagePlayTime: 0,
      topPlayers: [],
    }

    if (globalStats.totalGames > 0) {
      globalStats.averageScore = Math.round(globalStats.totalScore / globalStats.totalGames)
    }

    if (globalStats.totalPlayers > 0) {
      globalStats.averagePlayTime = Math.round(globalStats.totalPlayTime / globalStats.totalPlayers)
    }

    const sortedPlayers = gameUsers.sort((a, b) => (b.high_score || 0) - (a.high_score || 0)).slice(0, 10)

    globalStats.topPlayers = sortedPlayers.map((user) => ({
      fid: user.fid,
      username: user.username || `user${user.fid}`,
      displayName: user.display_name || `Toad User ${user.fid}`,
      pfpUrl: user.pfp_url,
      highScore: user.high_score || 0,
      gamesPlayed: user.games_played || 0,
      totalScore: user.total_score || 0,
      playTime: user.time_played_minutes || 0,
    }))

    let userStats: UserGameStats | null = null
    if (fid) {
      const userFid = Number.parseInt(fid)
      const user = await pointsDatabase.getUser(userFid)

      if (user) {
        const userRank =
          gameUsers.sort((a, b) => (b.high_score || 0) - (a.high_score || 0)).findIndex((u) => u.fid === userFid) + 1

        const level = Math.floor((user.total_score || 0) / 1000) + 1

        const achievements: string[] = []
        if ((user.games_played || 0) >= 1) achievements.push("First Game")
        if ((user.games_played || 0) >= 10) achievements.push("Veteran Player")
        if ((user.games_played || 0) >= 50) achievements.push("Game Master")
        if ((user.high_score || 0) >= 1000) achievements.push("High Scorer")
        if ((user.high_score || 0) >= 5000) achievements.push("Score Crusher")
        if ((user.high_score || 0) >= 10000) achievements.push("Legend")
        if ((user.time_played_minutes || 0) >= 60) achievements.push("Time Keeper")
        if ((user.time_played_minutes || 0) >= 300) achievements.push("Dedicated")
        if ((user.treasures_found || 0) >= 5) achievements.push("Treasure Hunter")
        if ((user.treasures_found || 0) >= 20) achievements.push("Treasure Master")

        const activities = await pointsDatabase.getActivities(userFid, 100)
        const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
        const weeklyGames = activities.filter(
          (activity) =>
            (activity.activity_type === "game_score" || activity.activity_type === "game_sync") &&
            new Date(activity.created_at).getTime() > weekAgo,
        ).length

        userStats = {
          fid: user.fid,
          username: user.username || `user${user.fid}`,
          displayName: user.display_name || `Toad User ${user.fid}`,
          pfpUrl: user.pfp_url,
          gamesPlayed: user.games_played || 0,
          totalScore: user.total_score || 0,
          highScore: user.high_score || 0,
          averageScore:
            (user.games_played || 0) > 0 ? Math.round((user.total_score || 0) / (user.games_played || 1)) : 0,
          totalPlayTime: user.time_played_minutes || 0,
          averagePlayTime:
            (user.games_played || 0) > 0 ? Math.round((user.time_played_minutes || 0) / (user.games_played || 1)) : 0,
          rank: userRank || 0,
          level,
          achievements,
          weeklyGames,
          lastPlayed: user.last_activity,
        }
      }
    }

    return NextResponse.json({
      success: true,
      stats: {
        global: globalStats,
        user: userStats,
      },
      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error("Game stats API error:", error)
    return NextResponse.json(
      {
        success: false,
        error: "Failed to fetch game stats",
        stats: null,
      },
      { status: 500 },
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const limited = await limitRoute(request, "game-stats")
    if (limited) return limited

    const parsedBody = await parseJsonBody(request)
    if (!parsedBody.ok) return badJsonResponse()
    const body = parsedBody.data
    const { action, gameData } = body
    const resolved = await resolvePointsFid(request)
    if (!resolved) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }
    const identity = resolved.identity

    const { fid, user } = await loadCaller(identity, resolved.fid)
    if (!fid) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    if (action === "get") {
      const rewards = user ? await rewardSnapshot(fid) : null
      if (!user) {
        return NextResponse.json({
          success: true,
          stats: {
            score: 0,
            highScore: 0,
            gamesPlayed: 0,
            totalPlayTime: 0,
            totalPlaySeconds: 0,
            treasuresCollected: 0,
            averageScore: 0,
          },
          rewards,
        })
      }

      return NextResponse.json({
        success: true,
        stats: statsPayload(user),
        rewards,
        points: {
          totalPoints: user.total_points || 0,
          availablePoints: user.available_points || 0,
        },
      })
    }

    if (!user) {
      return NextResponse.json({ error: "Failed to get or create user" }, { status: 500 })
    }

    // Per-FID and per-wallet rate limiting on mutating actions (start / update)
    const identityWallet = identity.kind === "wallet" && identity.wallet ? identity.wallet.toLowerCase() : (user.wallet_address ? String(user.wallet_address).toLowerCase() : null)
    const fidLimitKey = `game-stats:${action === "start" ? "start" : "submit"}:fid:${fid}`
    const fidLimitMax = action === "start" ? 15 : 20
    const fidLimitRes = (await sharedRateLimit(fidLimitKey, fidLimitMax, 60_000)) ?? rateLimit(fidLimitKey, fidLimitMax, 60_000)
    if (!fidLimitRes.ok) {
      const retryAfter = Math.max(1, Math.ceil((fidLimitRes.resetAt - Date.now()) / 1000))
      return NextResponse.json(
        { error: "Too many game requests. Give the pond a moment and try again." },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      )
    }
    if (identityWallet) {
      const walletLimitKey = `game-stats:${action === "start" ? "start" : "submit"}:wallet:${identityWallet}`
      const walletLimitRes = (await sharedRateLimit(walletLimitKey, fidLimitMax, 60_000)) ?? rateLimit(walletLimitKey, fidLimitMax, 60_000)
      if (!walletLimitRes.ok) {
        const retryAfter = Math.max(1, Math.ceil((walletLimitRes.resetAt - Date.now()) / 1000))
        return NextResponse.json(
          { error: "Too many game requests for this wallet. Try again shortly." },
          { status: 429, headers: { "Retry-After": String(retryAfter) } },
        )
      }
    }

    if (action === "start") {
      const open = await findOpenSession(fid)
      if (open) {
        await closeSession(open.id, fid, (open.metadata || {}) as SessionMeta, { closedAt: new Date().toISOString() })
      }
      const sessionId = crypto.randomUUID()
      const startedAtMs = Date.now()
      const startedAt = new Date(startedAtMs).toISOString()
      const sessionToken = signGameSessionToken({ sessionId, fid, wallet: identityWallet, startedAtMs })
      const { error } = await supabase.from("user_activities").insert([
        {
          fid,
          activity_type: "game_session",
          points_earned: 0,
          metadata: { sessionId, status: "open", startedAt },
        },
      ])
      if (error) {
        console.error("Failed to start game session:", error)
        return NextResponse.json({ error: "Failed to start game session" }, { status: 500 })
      }
      return NextResponse.json({
        success: true,
        sessionId,
        sessionToken,
        startedAt,
        minSessionSeconds: GAME_PLAY_RULES.minSessionSeconds,
      })
    }

    if (!gameData) {
      return NextResponse.json({ error: "Game data required for updates" }, { status: 400 })
    }

    const open = await findOpenSession(fid)
    if (!open) {
      return NextResponse.json({ error: "No open game session. Tap Play to start a run." }, { status: 409 })
    }
    const meta = (open.metadata || {}) as SessionMeta
    const startedAt = meta.startedAt || open.created_at
    const durationSeconds = sessionAgeSeconds(startedAt)

    if (Number.isFinite(gameData.playSeconds) || Number.isFinite(gameData.playTime)) {
      const requested = Number.isFinite(gameData.playSeconds)
        ? gameData.playSeconds
        : Number(gameData.playTime) * 60
      const delta = clampPlayDelta(requested)
      if (delta > 0) {
        const totalSeconds = (user.time_played_seconds || 0) + delta
        const { data: updatedUser, error: updateError } = await supabase
          .from("user_profiles")
          .update({
            time_played_seconds: totalSeconds,
            time_played_minutes: Math.floor(totalSeconds / 60),
            last_activity: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", user.id)
          .select()
          .single()
        if (updateError) {
          console.error("Failed to update play time:", updateError)
          return NextResponse.json({ error: "Failed to update game stats" }, { status: 500 })
        }
        await syncLeaderboard(updatedUser)
        if (!Number.isFinite(gameData.score)) {
          return NextResponse.json({
            success: true,
            message: "Play time updated",
            updatedStats: statsPayload(updatedUser),
          })
        }
      } else if (!Number.isFinite(gameData.score)) {
        return NextResponse.json({ success: true, message: "No play time to save" })
      }
    }

    if (!Number.isFinite(gameData.score)) {
      return NextResponse.json({ error: "Score required to finish a run" }, { status: 400 })
    }

    // Require a valid server-issued, signed, single-use session token bound to this FID & open session.
    const rawSessionToken = body.sessionToken ?? gameData.sessionToken
    const tokenCheck = verifyGameSessionToken(rawSessionToken, { fid, wallet: identityWallet })
    if (!tokenCheck.ok || tokenCheck.payload.sessionId !== meta.sessionId) {
      return NextResponse.json(
        { error: "Invalid or expired game session token. Tap Play to start a fresh run." },
        { status: 403 },
      )
    }

    const parsed = parseGameScore({ score: gameData.score, treasures: gameData.treasures ?? 0 })
    if ("error" in parsed) {
      return NextResponse.json({ error: parsed.error }, { status: 400 })
    }

    const serverDurationSeconds = sessionAgeSeconds(tokenCheck.payload.startedAtMs)
    const effectiveDuration = Math.min(durationSeconds, serverDurationSeconds)

    if (effectiveDuration < GAME_PLAY_RULES.minSessionSeconds) {
      return NextResponse.json(
        { error: `Keep playing for at least ${GAME_PLAY_RULES.minSessionSeconds} seconds before a score can save.` },
        { status: 400 },
      )
    }
    if (effectiveDuration > GAME_PLAY_RULES.maxSessionSeconds) {
      await closeSession(open.id, fid, meta)
      return NextResponse.json({ error: "This play session expired. Start a new run." }, { status: 409 })
    }

    const plausibility = validateRunPlausibility(parsed, effectiveDuration)
    if (!plausibility.ok) {
      await closeSession(open.id, fid, meta, { rejectedReason: "implausible_rate" })
      return NextResponse.json({ error: plausibility.error }, { status: 400 })
    }

    // Cooldown between consecutive scored submissions to block rapid burst farming.
    const { data: lastScoreRows } = await supabase
      .from("user_activities")
      .select("created_at")
      .eq("fid", fid)
      .eq("activity_type", "game_score")
      .order("created_at", { ascending: false })
      .limit(1)
    if (lastScoreRows && lastScoreRows.length > 0) {
      const sinceLast = sessionAgeSeconds(lastScoreRows[0].created_at)
      if (sinceLast < GAME_PLAY_RULES.minCooldownBetweenRunsSeconds) {
        return NextResponse.json(
          { error: "Please wait a few seconds before submitting another run." },
          { status: 429 },
        )
      }
    }

    const closed = await closeSession(open.id, fid, meta, {
      sessionId: meta.sessionId,
    })
    if (!closed) {
      return NextResponse.json({ error: "This run was already saved." }, { status: 409 })
    }

    if (!isCompletedRun(parsed, durationSeconds)) {
      return NextResponse.json({
        success: true,
        recorded: false,
        message: "Run ended too quickly to count.",
        pointsEarned: 0,
      })
    }

    const rewards = await rewardSnapshot(fid)
    if (rewards.gamesToday >= GAME_PLAY_RULES.maxScoredGamesPerDay) {
      return NextResponse.json({
        success: true,
        recorded: false,
        message: "Daily scored-game limit reached. Play again tomorrow.",
        pointsEarned: 0,
        rewards,
      })
    }
    if (rewards.gamesThisHour >= GAME_PLAY_RULES.maxScoredGamesPerHour) {
      return NextResponse.json({
        success: true,
        recorded: false,
        message: "Hourly scored-game limit reached. Try again later.",
        pointsEarned: 0,
        rewards,
      })
    }

    const requestedPoints = pointsForRun(parsed)
    await pointsDatabase.checkWeeklyReset(fid)
    const fresh = (await pointsDatabase.getUser(fid)) || user
    const pointsEarned = pointsAfterDailyCap(rewards.pointsEarnedToday, requestedPoints)

    const updates = {
      total_score: (fresh.total_score || 0) + parsed.score,
      high_score: Math.max(fresh.high_score || 0, parsed.score),
      games_played: (fresh.games_played || 0) + 1,
      treasures_found: (fresh.treasures_found || 0) + parsed.treasures,
      last_activity: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const { data: updatedUser, error: updateError } = await supabase
      .from("user_profiles")
      .update(updates)
      .eq("id", fresh.id)
      .select()
      .single()

    if (updateError) {
      console.error("Failed to update game stats:", updateError)
      return NextResponse.json({ error: "Failed to update game stats" }, { status: 500 })
    }

    if (pointsEarned > 0) {
      await pointsDatabase.addPoints(fid, pointsEarned)
    }

    await supabase.from("user_activities").insert([
      {
        fid,
        activity_type: "game_score",
        points_earned: pointsEarned,
        metadata: {
          sessionId: meta.sessionId || null,
          score: parsed.score,
          treasures: parsed.treasures,
          durationSeconds,
          requestedPoints,
          pointsEarned,
        },
      },
    ])

    const credited = (await pointsDatabase.getUser(fid)) || updatedUser
    await syncLeaderboard(credited)
    const nextRewards = await rewardSnapshot(fid)

    return NextResponse.json({
      success: true,
      recorded: true,
      message: "Game stats updated",
      pointsEarned,
      points: {
        totalPoints: credited.total_points || 0,
        availablePoints: credited.available_points || 0,
      },
      rewards: nextRewards,
      updatedStats: {
        ...statsPayload(credited),
        treasuresFound: credited.treasures_found,
        itemsCollected: credited.items_collected,
      },
    })
  } catch (error) {
    console.error("Game stats update error:", error)
    return NextResponse.json(
      {
        error: "Failed to update game stats",
      },
      { status: 500 },
    )
  }
}
