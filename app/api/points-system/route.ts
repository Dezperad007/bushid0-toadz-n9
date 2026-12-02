import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { db, COOLDOWN_COLUMNS, TOKEN_CONVERSION, calculateTokenValue } from "../../../lib/database"
import { isInternalRequest } from "@/lib/internal-auth"

// Activity point values
// 100 points = $0.01 worth of random element at current market price
const ACTIVITY_POINTS = {
  market_refresh: 100, // Once per day (reveal) = $0.01
  app_share: 100, // Every 24 hours
  daily_login: 25, // Every 24 hours
  first_time: 100, // One time bonus = $0.01
  game_play: 30, // Every 4 hours
  referral_bonus: 50, // When someone uses your referral
  referral_signup: 25, // When you use a referral
}

// Cooldown periods (in hours) - MUST MATCH get_user_cooldown_status SQL function
const COOLDOWN_HOURS = {
  market_refresh: 7, // 7 hours for reveal (matches SQL)
  app_share: 24, // 24 hours for share
  daily_login: 24, // 24 hours for daily login
  game_play: 4, // 4 hours for game
}


// GET endpoint - fetch user points for a verified caller (via /api/auth/points).
// External unauthenticated clients cannot getOrCreate a row, read another
// user's activity, or mint a referral code. Public leaderboard totals live
// on /api/leaderboard, which is unchanged.
export async function GET(request: NextRequest) {
  try {
    if (!isInternalRequest(request)) {
      return NextResponse.json({ error: "Unauthorized. Use /api/auth/points." }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const fid = searchParams.get("fid")
    const action = searchParams.get("action")

    if (!fid) {
      return NextResponse.json({ error: "FID required" }, { status: 400 })
    }

    const userFid = Number.parseInt(fid)

    // Handle special actions
    if (action === "generate-referral") {
      const referralCode = `TOAD${userFid}${Date.now().toString(36).toUpperCase()}`
      const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

      return NextResponse.json({
        referralCode,
        referralUrl: `${baseUrl}?ref=${referralCode}`,
        points: 50,
      })
    }

    if (action === "stats") {
      const stats = await db.getGlobalStats()
      return NextResponse.json({
        database: stats,
        timestamp: new Date().toISOString(),
      })
    }

    let user = await db.getOrCreateUser(userFid, {
      username: `user_${userFid}`,
      display_name: `User ${userFid}`,
    })

    if (!user) {
      return NextResponse.json({ error: "Failed to get or create user" }, { status: 500 })
    }

    // Check weekly points reset (7-day expiry)
    const resetResult = await db.checkWeeklyReset(userFid)
    if (resetResult.wasReset) {
      // Re-fetch user after reset
      user = (await db.getUser(userFid)) || user
    }

    await db.updateUserStreak(userFid)

    // Re-fetch user after streak update so we return fresh streak_days
    user = (await db.getUser(userFid)) || user

    if (action === "cooldown-status") {
      const cooldownStatus = await db.getCooldownStatus(userFid)
      return NextResponse.json(cooldownStatus)
    }

    const activities = await db.getActivities(userFid, 50)

    // Calculate token value
    const tokenValue = calculateTokenValue(user.available_points)


    return NextResponse.json({
      points: {
        fid: user.fid,
        totalPoints: user.total_points,
        availablePoints: user.available_points,
        claimedTokens: user.claimed_tokens,
        streakDays: user.streak_days,
        lastActivity: user.last_activity,
        activities: activities.map((a: any) => ({
          type: a.activity_type,
          points: a.points_earned,
          timestamp: a.created_at,
          metadata: a.metadata,
        })),
      },
      tokenValue,
      pointsConfig: {
        revealBonus: ACTIVITY_POINTS.market_refresh,
        spreadToadLore: ACTIVITY_POINTS.app_share,
        dailyLogin: ACTIVITY_POINTS.daily_login,
        firstTime: ACTIVITY_POINTS.first_time,
        gamePlay: ACTIVITY_POINTS.game_play,
        minPoints: TOKEN_CONVERSION.minPoints,
        maxTokens: TOKEN_CONVERSION.maxTokens,
        dollarsPerPoint: TOKEN_CONVERSION.dollarsPerPoint,
        cooldowns: COOLDOWN_HOURS,
      },
      database: await db.getGlobalStats(),
    })
  } catch (error) {
    console.error("Points GET error:", error)
    return NextResponse.json(
      {
        error: "Failed to fetch points",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}

// ============================================================================
// SECURITY: This endpoint requires internal authentication.
// Points can ONLY be awarded by internal server calls, NOT external requests.
// ============================================================================
// Browser clients must go through /api/auth/points, which forwards here with the secret.

// POST endpoint - add activity and award points
// Protected by rate limiting per FID (max 10 actions/hour)
export async function POST(request: NextRequest) {
  try {
    if (!isInternalRequest(request)) {
      console.error("[SECURITY] Unauthenticated POST to /api/points-system rejected")
      return NextResponse.json({ error: "Unauthorized. Use /api/auth/points." }, { status: 401 })
    }

    const __jb146 = await parseJsonBody(request)
    if (!__jb146.ok) return badJsonResponse()
    const body = __jb146.data
    const { fid, activityType, metadata = {}, walletAddress } = body

    if (!fid || !activityType) {
      console.error("[v0] Missing fid or activityType")
      return NextResponse.json({ error: "FID and activityType required" }, { status: 400 })
    }

    // SECURITY: Rate limit per FID - max 10 point-earning actions per hour
    const rateLimitKey = `points_${fid}_${new Date().getUTCHours()}`
    let currentHourActivities: any[] = []
    try {
      currentHourActivities = await db.getActivities(fid, 100)
    } catch (activityError) {
      console.error("[v0] Error getting activities for rate limit:", activityError)
      // Continue anyway - don't block on rate limit check error
    }

    const thisHourActivities = currentHourActivities.filter((a) => {
      const activityTime = new Date(a.created_at)
      const hourAgo = new Date(Date.now() - 60 * 60 * 1000)
      return activityTime > hourAgo
    })

    if (thisHourActivities.length >= 10) {
      console.error(`[SECURITY] Rate limit exceeded for FID ${fid}: ${thisHourActivities.length} activities this hour`)
      return NextResponse.json(
        { error: "Rate limit exceeded. Try again later.", rateLimited: true },
        { status: 429 }
      )
    }

    let user = await db.getOrCreateUser(fid, {
      username: `user_${fid}`,
      display_name: `User ${fid}`,
      wallet_address: walletAddress ? walletAddress.toLowerCase() : undefined,
    })

    if (!user) {
      console.error("[v0] Failed to get or create user")
      return NextResponse.json({ error: "Failed to get or create user" }, { status: 500 })
    }

    // Backfill wallet_address on existing rows so the leaderboard and game/profile
    // syncing can match this user by wallet (older rows were created without it).
    if (walletAddress && !user.wallet_address) {
      await db.updateUserWallet(fid, walletAddress.toLowerCase())
      user.wallet_address = walletAddress.toLowerCase()
    }

    // Check weekly points reset before awarding new points
    const resetResult = await db.checkWeeklyReset(fid)
    if (resetResult.wasReset) {
      user = (await db.getUser(fid)) || user
    }

    await db.updateUserStreak(fid)

    // Re-fetch user after streak update for fresh streak_days
    user = (await db.getUser(fid)) || user

    const cooldownStatus = await db.getCooldownStatus(fid)
    let canClaim = true
    let hoursLeft = 0

    if (cooldownStatus) {
      switch (activityType) {
        case "daily_login":
          canClaim = cooldownStatus.can_claim_login ?? true
          hoursLeft = cooldownStatus.login_hours_left ?? 0
          break
        case "market_refresh":
          canClaim = cooldownStatus.can_claim_reveal
          hoursLeft = cooldownStatus.reveal_hours_left
          break
        case "app_share":
          canClaim = cooldownStatus.can_claim_share
          hoursLeft = cooldownStatus.share_hours_left
          break
        case "game_play":
          canClaim = cooldownStatus.can_claim_game
          hoursLeft = cooldownStatus.game_hours_left
          break
      }
    }

    if (!canClaim && activityType !== "first_time") {
      return NextResponse.json({
        success: false,
        pointsEarned: 0,
        onCooldown: true,
        hoursLeft,
        message: `You can claim this reward again in ${hoursLeft} hours`,
        totalPoints: user.total_points,
        availablePoints: user.available_points,
      })
    }

    // Calculate points to award
    const pointsToAward = ACTIVITY_POINTS[activityType as keyof typeof ACTIVITY_POINTS] || 0

    if (pointsToAward === 0) {
      console.error(`[v0] Invalid activity type: ${activityType}`)
      return NextResponse.json({ error: "Invalid activity type" }, { status: 400 })
    }

    // One-time bonus: only if this account has never received it.
    if (activityType === "first_time" && (await db.hasActivity(fid, "first_time"))) {
      return NextResponse.json({
        success: false,
        pointsEarned: 0,
        onCooldown: true,
        message: "This one-time bonus was already claimed",
        totalPoints: user.total_points,
        availablePoints: user.available_points,
      })
    }

    // Take the cooldown slot atomically BEFORE crediting, so two requests fired at
    // once cannot both be paid (the status check above is only a fast path).
    const cooldownColumn = COOLDOWN_COLUMNS[activityType]
    const previousStamp = cooldownColumn ? ((user as unknown as Record<string, string | null | undefined>)[cooldownColumn] ?? null) : null
    let slotStamp: string | null = null
    if (cooldownColumn && activityType in COOLDOWN_HOURS) {
      const slot = await db.claimCooldownSlot(fid, activityType, COOLDOWN_HOURS[activityType as keyof typeof COOLDOWN_HOURS])
      if (slot === null) {
        return NextResponse.json({
          success: false,
          pointsEarned: 0,
          onCooldown: true,
          hoursLeft: Math.max(hoursLeft, 1),
          message: "You already claimed this reward. Try again later",
          totalPoints: user.total_points,
          availablePoints: user.available_points,
        })
      }
      slotStamp = slot ?? null
    }

    let activityResult
    try {
      activityResult = await db.addActivity(fid, activityType, pointsToAward, metadata)
    } catch (awardError) {
      // The slot was taken but nothing was credited: give it back so they can retry.
      if (slotStamp) await db.releaseCooldownSlot(fid, activityType, slotStamp, previousStamp).catch(() => {})
      throw awardError
    }

    if (!activityResult) {
      console.error("[v0] Failed to add activity")
      return NextResponse.json({ error: "Failed to add activity" }, { status: 500 })
    }

    const updatedUser = await db.getUser(fid)

    if (!updatedUser) {
      console.error("[v0] Failed to fetch updated user after activity")
      return NextResponse.json({ error: "Failed to fetch updated user" }, { status: 500 })
    }


    return NextResponse.json({
      success: true,
      pointsEarned: pointsToAward,
      totalPoints: updatedUser.total_points,
      availablePoints: updatedUser.available_points,
      tokenValue: calculateTokenValue(updatedUser.available_points),
      database: await db.getGlobalStats(),
    })
  } catch (error) {
    console.error("[v0] Points POST error:", error)
    const errorMessage = error instanceof Error ? error.message : "Unknown error"
    console.error("[v0] Error details:", errorMessage)
    return NextResponse.json(
      {
        error: "Failed to add activity",
      },
      { status: 500 },
    )
  }
}

// PATCH endpoint to handle post-claim point deductions
export async function PATCH(request: NextRequest) {
  // Only reachable via /api/auth/points, which verifies the caller and pins fid to them.
  if (!isInternalRequest(request)) {
    return NextResponse.json({ error: "Unauthorized. Use /api/auth/points." }, { status: 401 })
  }
  try {
    const __jb292 = await parseJsonBody(request)
    if (!__jb292.ok) return badJsonResponse()
    const body = __jb292.data
    const { fid, pointsUsed, tokensReceived, transactionHash, baseAppProfile } = body

    if (!fid) {
      return NextResponse.json({ error: "FID required" }, { status: 400 })
    }


    const user = await db.getUser(fid)

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    // Handle claim completion - deduct points
    if (pointsUsed && tokensReceived) {

      const newAvailablePoints = Math.max(0, user.available_points - pointsUsed)

      // Deduct points using database method
      const success = await db.deductPoints(fid, pointsUsed, tokensReceived, transactionHash)

      if (!success) {
        return NextResponse.json({ error: "Failed to deduct points" }, { status: 500 })
      }

      const updatedUser = await db.getUser(fid)

      if (!updatedUser) {
        return NextResponse.json({ error: "Failed to fetch updated user" }, { status: 500 })
      }


      return NextResponse.json({
        success: true,
        message: "Points deducted successfully",
        points: {
          totalPoints: updatedUser.total_points,
          availablePoints: updatedUser.available_points,
          claimedTokens: updatedUser.claimed_tokens,
        },
      })
    }

    // Handle Base App profile update
    if (baseAppProfile) {

      const success = await db.updateUserProfile(fid, {
        username: baseAppProfile.username,
        display_name: baseAppProfile.displayName,
        avatar_url: baseAppProfile.avatar,
      })

      if (!success) {
        return NextResponse.json({ error: "Failed to update profile" }, { status: 500 })
      }

      return NextResponse.json({ success: true, message: "Profile updated" })
    }

    return NextResponse.json({ error: "Invalid PATCH request" }, { status: 400 })
  } catch (error) {
    console.error("Points PATCH error:", error)
    return NextResponse.json(
      {
        error: "Failed to update points",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}
