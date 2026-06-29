import { type NextRequest, NextResponse } from "next/server"
import { pointsDatabase, supabase } from "@/lib/database"
import { walletToFid } from "@/lib/wallet-fid"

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

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const fid = searchParams.get("fid")

    console.log(`🎮 Fetching game stats${fid ? ` for FID ${fid}` : " (global)"}...`)

    // Get leaderboard from database (sorted by total_points, but we'll re-sort by high_score)
    const allUsers = await pointsDatabase.getLeaderboard(1000)

    if (allUsers.length === 0) {
      console.log("🎮 No users found in database")
      return NextResponse.json({
        success: false,
        error: "No users found",
        stats: null,
      })
    }

    // Filter users who have played games
    const gameUsers = allUsers.filter((user) => (user.games_played || 0) > 0)

    // Calculate global game statistics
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

    // Calculate averages safely
    if (globalStats.totalGames > 0) {
      globalStats.averageScore = Math.round(globalStats.totalScore / globalStats.totalGames)
    }

    if (globalStats.totalPlayers > 0) {
      globalStats.averagePlayTime = Math.round(globalStats.totalPlayTime / globalStats.totalPlayers)
    }

    // Get top 10 players sorted by high score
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

    // If specific user requested, get their stats
    let userStats: UserGameStats | null = null
    if (fid) {
      const userFid = Number.parseInt(fid)
      const user = await pointsDatabase.getUser(userFid)

      if (user) {
        // Calculate user's rank based on high score
        const userRank =
          gameUsers.sort((a, b) => (b.high_score || 0) - (a.high_score || 0)).findIndex((u) => u.fid === userFid) + 1

        // Calculate level based on total score
        const level = Math.floor((user.total_score || 0) / 1000) + 1

        // Generate achievements based on stats
        const achievements: string[] = []
        if ((user.games_played || 0) >= 1) achievements.push("🎮 First Game")
        if ((user.games_played || 0) >= 10) achievements.push("🏆 Veteran Player")
        if ((user.games_played || 0) >= 50) achievements.push("👑 Game Master")
        if ((user.high_score || 0) >= 1000) achievements.push("⭐ High Scorer")
        if ((user.high_score || 0) >= 5000) achievements.push("🚀 Score Crusher")
        if ((user.high_score || 0) >= 10000) achievements.push("💎 Legend")
        if ((user.time_played_minutes || 0) >= 60) achievements.push("⏰ Time Keeper")
        if ((user.time_played_minutes || 0) >= 300) achievements.push("🎯 Dedicated")
        if ((user.treasures_found || 0) >= 5) achievements.push("💰 Treasure Hunter")
        if ((user.treasures_found || 0) >= 20) achievements.push("🏴‍☠️ Treasure Master")

        // Calculate weekly games (last 7 days)
        const activities = await pointsDatabase.getActivities(userFid, 100)
        const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
        const weeklyGames = activities.filter(
          (activity) => activity.activity_type === "game_sync" && new Date(activity.created_at).getTime() > weekAgo,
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

    console.log(`🎮 Game stats calculated:`, {
      globalPlayers: globalStats.totalPlayers,
      globalGames: globalStats.totalGames,
      globalHighScore: globalStats.highScore,
      userRequested: !!fid,
      userFound: !!userStats,
    })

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
        details: error instanceof Error ? error.message : "Unknown error",
        stats: null,
      },
      { status: 500 },
    )
  }
}

// Update user game stats
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { fid, walletAddress, action, gameData } = body

    // Accept either FID or wallet address
    if (!fid && !walletAddress) {
      return NextResponse.json({ error: "FID or wallet address required" }, { status: 400 })
    }

    const userFid = fid ? Number.parseInt(fid) : null
    const wallet = walletAddress?.toLowerCase()

    // Handle "get" action for fetching stats
    if (action === "get") {
      console.log(`🎮 Fetching game stats for ${userFid ? `FID ${userFid}` : `wallet ${wallet}`}`)

      let user = null
      
      if (userFid) {
        user = await pointsDatabase.getUser(userFid)
      } else if (wallet) {
        // Resolve the CANONICAL fid for this wallet so game stats read from the
        // exact same row that the points system uses.
        const canonicalFid = walletToFid(wallet)
        user = await pointsDatabase.getUser(canonicalFid)

        // Fallback: legacy rows may have been stored by wallet_address only
        if (!user) {
          const { data } = await supabase
            .from("user_profiles")
            .select("*")
            .ilike("wallet_address", wallet)
            .maybeSingle()
          user = data
        }
      }

      if (!user) {
        return NextResponse.json({
          success: true,
          stats: {
            score: 0,
            highScore: 0,
            gamesPlayed: 0,
            totalPlayTime: 0,
            treasuresCollected: 0,
            averageScore: 0,
          },
        })
      }

      return NextResponse.json({
        success: true,
        stats: {
          score: user.total_score || 0,
          highScore: user.high_score || 0,
          gamesPlayed: user.games_played || 0,
          totalPlayTime: user.time_played_minutes || 0,
          totalPlaySeconds: user.time_played_seconds || 0,
          treasuresCollected: user.treasures_found || 0,
          averageScore: (user.games_played || 0) > 0 ? Math.round((user.total_score || 0) / user.games_played) : 0,
        },
      })
    }

    // Handle game data updates
    if (!gameData) {
      return NextResponse.json({ error: "Game data required for updates" }, { status: 400 })
    }

    console.log(`🎮 Updating game stats for ${userFid ? `FID ${userFid}` : `wallet ${wallet}`}:`, gameData)

    let user = null
    
    if (userFid) {
      // Get or create user by FID
      user = await pointsDatabase.getUser(userFid)
      if (!user) {
        user = await pointsDatabase.getOrCreateUser(userFid)
      }
    } else if (wallet) {
      // Resolve the CANONICAL fid for this wallet and get/create that SAME row
      // the points system uses. This unifies game stats with points + profile,
      // so everything shows up together on the leaderboard.
      const canonicalFid = walletToFid(wallet)
      user = await pointsDatabase.getOrCreateUser(canonicalFid, {
        username: `@${wallet.slice(0, 8)}`,
        display_name: `Base User`,
        wallet_address: wallet,
      })

      // Backfill wallet_address if the row predates wallet unification
      if (user && !user.wallet_address) {
        await pointsDatabase.updateUserWallet(canonicalFid, wallet)
        user.wallet_address = wallet
      }
    }

    if (!user) {
      return NextResponse.json({ error: "Failed to get or create user" }, { status: 500 })
    }

    // Prepare updates object
    const updates: any = {
      last_activity: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    // NOTE: games_played is intentionally NOT incremented on newSession anymore.
    // It now increments together with a recorded score (below) so that
    // games_played always equals the number of games that contributed to
    // total_score -- making Avg Score = total_score / games_played consistent.

    // Use Number.isFinite checks so a legitimate score/treasure value of 0 is still
    // recorded (a plain truthy check would silently drop 0). A score message marks a
    // COMPLETED game, so this is also where we count the game.
    if (Number.isFinite(gameData.score)) {
      updates.total_score = (user.total_score || 0) + gameData.score
      updates.high_score = Math.max(user.high_score || 0, gameData.score)
      updates.games_played = (user.games_played || 0) + 1
    }

    // Playtime is now tracked in SECONDS for accuracy; minutes is derived from the
    // running total so existing minute-based displays keep working.
    if (Number.isFinite(gameData.playSeconds) && gameData.playSeconds > 0) {
      const totalSeconds = (user.time_played_seconds || 0) + Math.round(gameData.playSeconds)
      updates.time_played_seconds = totalSeconds
      updates.time_played_minutes = Math.floor(totalSeconds / 60)
    } else if (Number.isFinite(gameData.playTime) && gameData.playTime > 0) {
      // Backward compat: older clients still send whole minutes.
      const totalSeconds = (user.time_played_seconds || 0) + gameData.playTime * 60
      updates.time_played_seconds = totalSeconds
      updates.time_played_minutes = Math.floor(totalSeconds / 60)
    }

    if (Number.isFinite(gameData.treasures) && gameData.treasures > 0) {
      updates.treasures_found = (user.treasures_found || 0) + gameData.treasures
    }

    if (gameData.items) {
      updates.items_collected = (user.items_collected || 0) + gameData.items
    }

    // Update user_profiles
    const { data: updatedUser, error: updateError } = await supabase
      .from("user_profiles")
      .update(updates)
      .eq("id", user.id)
      .select()
      .single()

    if (updateError) {
      console.error("Failed to update game stats:", updateError)
      return NextResponse.json({ error: "Failed to update game stats" }, { status: 500 })
    }

    // Also update user_leaderboard if it exists (sync both tables)
    await supabase
      .from("user_leaderboard")
      .upsert({
        fid: user.fid,
        wallet_address: user.wallet_address,
        username: user.username,
        display_name: user.display_name,
        pfp_url: user.pfp_url,
        games_played: updatedUser.games_played,
        total_score: updatedUser.total_score,
        high_score: updatedUser.high_score,
        time_played_minutes: updatedUser.time_played_minutes,
        treasures_found: updatedUser.treasures_found,
        total_points: updatedUser.total_points,
        available_points: updatedUser.available_points,
        claimed_tokens: updatedUser.claimed_tokens,
        streak_days: updatedUser.streak_days,
        last_active: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, {
        onConflict: 'fid',
      })

    console.log(`🎮 Game stats updated for ${userFid ? `FID ${userFid}` : `wallet ${wallet}`}`)

    return NextResponse.json({
      success: true,
      message: "Game stats updated",
      updatedStats: {
        gamesPlayed: updatedUser.games_played,
        totalScore: updatedUser.total_score,
        highScore: updatedUser.high_score,
        totalPlayTime: updatedUser.time_played_minutes,
        totalPlaySeconds: updatedUser.time_played_seconds,
        treasuresFound: updatedUser.treasures_found,
        itemsCollected: updatedUser.items_collected,
      },
    })
  } catch (error) {
    console.error("Game stats update error:", error)
    return NextResponse.json(
      {
        error: "Failed to update game stats",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}
