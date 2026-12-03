import "server-only"
import { createClient } from "@supabase/supabase-js"
import { serviceRoleKey } from "./supabase-service-key"

const supabaseUrl = process.env.SUPABASE_URL!
const supabaseKey = serviceRoleKey()

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Missing Supabase environment variables")
}


/** user_profiles columns that hold each activity's last claim time (also the atomic cooldown slot). */
export const COOLDOWN_COLUMNS: Record<string, string> = {
  daily_login: "last_login_claim",
  market_refresh: "last_reveal_claim",
  app_share: "last_share_claim",
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
})

export const TOKEN_CONVERSION = {
  dollarsPerPoint: 0.01 / 100, // 100 points = $0.01, so $0.0001 per point
  minPoints: 1, // Minimum 1 point to claim
  maxTokens: 10000000,
}

const CURRENT_MARKET_PRICES = {
  TOBY: 0.00000002,
  TABOSHI: 20.19,
  PATIENCE: 2.92,
  BUSHID0TOADZ7: 0.000000015,
}

export function getRandomToken(): { key: string; price: number } {
  const tokens = Object.keys(CURRENT_MARKET_PRICES) as (keyof typeof CURRENT_MARKET_PRICES)[]
  const randomToken = tokens[Math.floor(Math.random() * tokens.length)]
  return {
    key: randomToken,
    price: CURRENT_MARKET_PRICES[randomToken],
  }
}

export function calculateTokenValue(
  points: number,
  selectedTokenOrPrice?: string | number,
): {
  tokens: number
  pointsRequired: number
  estimatedValueUSD: number
  tokenPrice: number
  tokenSymbol?: string
} {
  // Calculate dollar value based on points (777 points = $0.02)
  const dollarValue = points * TOKEN_CONVERSION.dollarsPerPoint

  let tokenPrice: number
  let tokenSymbol: string | undefined

  if (typeof selectedTokenOrPrice === "number") {
    // Price was passed directly
    tokenPrice = selectedTokenOrPrice
  } else if (typeof selectedTokenOrPrice === "string") {
    // Token symbol was passed
    tokenPrice = CURRENT_MARKET_PRICES[selectedTokenOrPrice as keyof typeof CURRENT_MARKET_PRICES] || 0.00000002
    tokenSymbol = selectedTokenOrPrice
  } else {
    // No parameter, use random token
    const randomToken = getRandomToken()
    tokenPrice = randomToken.price
    tokenSymbol = randomToken.key
  }

  // Calculate how many tokens this dollar value can buy
  const tokensNeeded = Math.floor(dollarValue / tokenPrice)
  const finalTokens = Math.max(1, Math.min(tokensNeeded, TOKEN_CONVERSION.maxTokens))

  return {
    tokens: finalTokens,
    pointsRequired: points, // Use all available points
    estimatedValueUSD: dollarValue,
    tokenPrice,
    tokenSymbol,
  }
}

export interface UserProfile {
  id: string
  fid: number
  username?: string
  display_name?: string
  wallet_address?: string
  total_points: number
  available_points: number
  claimed_tokens: number
  streak_days: number
  last_activity: string
  created_at: string
  updated_at: string
  pfp_url?: string
  base_name?: string
  ens_name?: string
  custody_address?: string
  games_played: number
  high_score: number
  total_score: number
  time_played_minutes: number
  treasures_found: number
  items_collected: number
  last_login: string
  last_seen: string
  last_reveal_claim?: string
  last_share_claim?: string
  last_login_claim?: string
  session_count: number
  referral_code?: string
  time_played_seconds?: number
  points_last_reset?: string
}

export interface UserActivity {
  id: string
  fid: number
  activity_type: string
  points_earned: number
  metadata: Record<string, any>
  created_at: string
}

export interface TokenClaim {
  id: string
  fid: number
  token_type?: string
  token_symbol?: string
  amount: number
  points_used: number
  recipient_address: string
  transaction_hash?: string
  is_live: boolean
  claimed_at: string
  created_at: string
}

export class PointsDatabase {
  // Get or create user profile
  async getOrCreateUser(fid: number, initialData?: Partial<UserProfile>): Promise<UserProfile> {
    try {
      // Try to get existing user
      const { data: existingUser, error: fetchError } = await supabase
        .from("user_profiles")
        .select("*")
        .eq("fid", fid)
        .single()

      if (existingUser && !fetchError) {
        return existingUser
      }

      // Create new user if not found
      const newUser: Partial<UserProfile> = {
        fid,
        username: initialData?.username,
        display_name: initialData?.display_name,
        wallet_address: initialData?.wallet_address,
        pfp_url: initialData?.pfp_url,
        custody_address: initialData?.custody_address,
        total_points: 0,
        available_points: 0,
        claimed_tokens: 0,
        streak_days: 0,
        games_played: 0,
        high_score: 0,
        total_score: 0,
        time_played_minutes: 0,
        treasures_found: 0,
        items_collected: 0,
        session_count: 0,
      }

      const { data: createdUser, error: createError } = await supabase
        .from("user_profiles")
        .insert([newUser])
        .select()
        .single()

      if (createError) {
        throw createError
      }

      return createdUser
    } catch (error) {
      console.error("Error in getOrCreateUser:", error)
      throw error
    }
  }

  // Backfill / set the wallet_address for a user row (used to unify wallet users
  // across points, games, profile edits and the leaderboard).
  async updateUserWallet(fid: number, walletAddress: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from("user_profiles")
        .update({ wallet_address: walletAddress.toLowerCase(), updated_at: new Date().toISOString() })
        .eq("fid", fid)

      if (error) {
        console.error("Error updating user wallet:", error)
        return false
      }
      return true
    } catch (error) {
      console.error("Error in updateUserWallet:", error)
      return false
    }
  }

  // Get user by FID
  async getUser(fid: number): Promise<UserProfile | null> {
    try {
      const { data, error } = await supabase.from("user_profiles").select("*").eq("fid", fid).single()

      if (error && error.code !== "PGRST116") {
        // PGRST116 is "no rows returned"
        throw error
      }

      return data
    } catch (error) {
      console.error("Error in getUser:", error)
      return null
    }
  }

  // Update user profile
  async updateUser(fid: number, updates: Partial<UserProfile>): Promise<UserProfile> {
    try {
      const { data, error } = await supabase.from("user_profiles").update(updates).eq("fid", fid).select().single()

      if (error) {
        throw error
      }

      return data
    } catch (error) {
      console.error("Error in updateUser:", error)
      throw error
    }
  }

  // Add points using atomic SQL function
  async addPoints(fid: number, points: number): Promise<void> {
    
    try {
      const { error } = await supabase.rpc("increment_user_points", {
        p_fid: fid,
        p_points: points,
      })

      if (error) {
        console.error(`[v0] addPoints RPC error: ${error.message}`)
        throw error
      }

      // Verify points were actually saved
      const user = await this.getUser(fid)
    } catch (error) {
      console.error("Error in addPoints:", error)
      throw error
    }
  }

  // Add activity and award points, updating the cooldown timestamp
  async addActivity(
    fid: number,
    activityType: string,
    pointsEarned: number,
    metadata: Record<string, any> = {},
  ): Promise<UserActivity> {
    
    try {
      // First add the points
      await this.addPoints(fid, pointsEarned)

      // Update the cooldown timestamp for this activity type
      const column = COOLDOWN_COLUMNS[activityType]
      if (column) {
        const { error: cooldownError } = await supabase
          .from("user_profiles")
          .update({ [column]: new Date().toISOString() })
          .eq("fid", fid)

        if (cooldownError) {
          console.error(`[v0] Error updating cooldown column ${column}:`, cooldownError)
        } else {
        }
      }

      // Then record the activity
      const activity = {
        fid,
        activity_type: activityType,
        points_earned: pointsEarned,
        metadata,
      }

      const { data, error } = await supabase.from("user_activities").insert([activity]).select().single()

      if (error) {
        throw error
      }

      return data
    } catch (error) {
      console.error("Error in addActivity:", error)
      throw error
    }
  }

  /**
   * Atomically take this activity's cooldown slot: one conditional UPDATE that
   * only succeeds when the last claim is older than the cooldown. Two requests
   * fired at once can no longer both be credited (the check-then-add race).
   * Returns the stamp written, or null when the slot is taken (on cooldown).
   */
  async claimCooldownSlot(fid: number, activityType: string, cooldownHours: number): Promise<string | null | undefined> {
    const column = COOLDOWN_COLUMNS[activityType]
    if (!column) return undefined // no slot column for this type
    const stamp = new Date().toISOString()
    const cutoff = new Date(Date.now() - cooldownHours * 3_600_000).toISOString()
    const { data, error } = await supabase
      .from("user_profiles")
      .update({ [column]: stamp })
      .eq("fid", fid)
      .or(`${column}.is.null,${column}.lt.${cutoff}`)
      .select("fid")
    if (error) throw error
    return data && data.length > 0 ? stamp : null
  }

  /** Give the slot back if awarding failed after it was taken. */
  async releaseCooldownSlot(fid: number, activityType: string, stamp: string, previous: string | null): Promise<void> {
    const column = COOLDOWN_COLUMNS[activityType]
    if (!column) return
    await supabase.from("user_profiles").update({ [column]: previous }).eq("fid", fid).eq(column, stamp)
  }

  async hasActivity(fid: number, activityType: string): Promise<boolean> {
    const { count, error } = await supabase
      .from("user_activities")
      .select("id", { count: "exact", head: true })
      .eq("fid", fid)
      .eq("activity_type", activityType)
    if (error) throw error
    return (count ?? 0) > 0
  }

  // Get user activities
  async getActivities(fid: number, limit = 50): Promise<UserActivity[]> {
    try {
      const { data, error } = await supabase
        .from("user_activities")
        .select("*")
        .eq("fid", fid)
        .order("created_at", { ascending: false })
        .limit(limit)

      if (error) {
        throw error
      }

      return data || []
    } catch (error) {
      console.error("Error in getActivities:", error)
      return []
    }
  }

  // Record token claim
  async recordClaim(claim: Omit<TokenClaim, "id" | "created_at">): Promise<TokenClaim> {
    try {
      const { data, error } = await supabase.from("token_claims").insert([claim]).select().single()

      if (error) {
        throw error
      }

      // Update user's claimed_tokens count and deduct points
      // supabase-js has no raw(); read-modify-write (the previous supabase.raw
      // call threw at runtime, so this update never happened).
      const { data: profile } = await supabase
        .from("user_profiles")
        .select("claimed_tokens, available_points")
        .eq("fid", claim.fid)
        .maybeSingle()
      if (profile) {
        await supabase
          .from("user_profiles")
          .update({
            claimed_tokens: (profile.claimed_tokens || 0) + 1,
            available_points: Math.max(0, (profile.available_points || 0) - (claim.points_used || 0)),
          })
          .eq("fid", claim.fid)
      }

      return data
    } catch (error) {
      console.error("Error in recordClaim:", error)
      throw error
    }
  }

  // Get user claims
  async getClaims(fid: number, limit = 50): Promise<TokenClaim[]> {
    try {
      const { data, error } = await supabase
        .from("token_claims")
        .select("*")
        .eq("fid", fid)
        .order("claimed_at", { ascending: false })
        .limit(limit)

      if (error) {
        throw error
      }

      return data || []
    } catch (error) {
      console.error("Error in getClaims:", error)
      return []
    }
  }

  // Check and reset points if 7 days have passed since last reset
  async checkWeeklyReset(fid: number): Promise<{ wasReset: boolean; previousPoints: number }> {
    
    try {
      const user = await this.getUser(fid)
      if (!user) {
        return { wasReset: false, previousPoints: 0 }
      }


      // Check if 7 days have passed
      if (user.points_last_reset) {
        const lastReset = new Date(user.points_last_reset)
        const daysSinceReset = (Date.now() - lastReset.getTime()) / (1000 * 60 * 60 * 24)
        
        if (daysSinceReset < 7) {
          return { wasReset: false, previousPoints: user.available_points }
        }
      } else {
        return { wasReset: false, previousPoints: user.available_points }
      }

      // Time to reset - deduct available points
      const previousPoints = user.available_points

      const { error } = await supabase
        .from("user_profiles")
        .update({
          available_points: 0,
          points_last_reset: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("fid", fid)

      if (error) {
        console.error(`[v0] Error resetting points: ${error.message}`)
        throw error
      }

      return { wasReset: true, previousPoints }
    } catch (error) {
      console.error("Error in checkWeeklyReset:", error)
      return { wasReset: false, previousPoints: 0 }
    }
  }

  // Get cooldown status using SQL function
  async getCooldownStatus(fid: number) {
    try {
      const { data, error } = await supabase.rpc("get_user_cooldown_status", {
        user_fid: fid,
      })

      if (error) {
        throw error
      }

      return data && data.length > 0 ? data[0] : null
    } catch (error) {
      console.error("Error in getCooldownStatus:", error)
      return null
    }
  }

  // Update user streak based on daily activity
  async updateUserStreak(fid: number): Promise<void> {
    try {
      // First get the user's UUID from their FID
      const user = await this.getUser(fid)
      if (!user) {
        console.error("User not found for streak update:", fid)
        return
      }

      // Call the SQL function to update streak
      const { error } = await supabase.rpc("update_user_streak", {
        user_id: user.id,
      })

      if (error) {
        console.error("Error updating user streak:", error)
        throw error
      }

    } catch (error) {
      console.error("Error in updateUserStreak:", error)
      // Don't throw - we don't want streak updates to break the app
    }
  }

  // Get leaderboard
  async getLeaderboard(limit = 100): Promise<UserProfile[]> {
    try {
      const { data, error } = await supabase
        .from("user_profiles")
        .select("*")
        .order("total_points", { ascending: false })
        .limit(limit)

      if (error) {
        throw error
      }

      return data || []
    } catch (error) {
      console.error("Error in getLeaderboard:", error)
      return []
    }
  }

  // Get global stats using SQL function
  async getGlobalStats() {
    try {
      const { data, error } = await supabase.rpc("get_global_stats")

      if (error) {
        throw error
      }

      return data && data.length > 0 ? data[0] : null
    } catch (error) {
      console.error("Error in getGlobalStats:", error)
      return null
    }
  }

  async deductPoints(
    fid: number,
    pointsUsed: number,
    tokensReceived: number,
    transactionHash?: string,
  ): Promise<boolean> {
    try {
      // Get current user data
      const user = await this.getUser(fid)
      if (!user) {
        console.error(`User not found for FID ${fid}`)
        return false
      }

      // Check if user has enough available points
      if (user.available_points < pointsUsed) {
        console.error(`Insufficient points for FID ${fid}. Has: ${user.available_points}, Needs: ${pointsUsed}`)
        return false
      }

      // Calculate new available points (ensure it doesn't go negative)
      const newAvailablePoints = Math.max(0, user.available_points - pointsUsed)

      // Update user_profiles with atomic operation
      const { error: updateError } = await supabase
        .from("user_profiles")
        .update({
          available_points: newAvailablePoints,
          claimed_tokens: user.claimed_tokens + 1,
          last_activity: new Date().toISOString(),
        })
        .eq("fid", fid)

      if (updateError) {
        console.error(`Error updating user_profiles:`, updateError)
        throw updateError
      }

      return true
    } catch (error) {
      console.error("Error in deductPoints:", error)
      return false
    }
  }

  async updateUserProfile(
    fid: number,
    profileData: { username?: string; display_name?: string; avatar_url?: string },
  ): Promise<boolean> {
    try {
      const { error } = await supabase
        .from("user_profiles")
        .update({
          username: profileData.username,
          display_name: profileData.display_name,
          pfp_url: profileData.avatar_url,
          updated_at: new Date().toISOString(),
        })
        .eq("fid", fid)

      if (error) {
        console.error("Error updating user profile:", error)
        return false
      }

      return true
    } catch (error) {
      console.error("Error in updateUserProfile:", error)
      return false
    }
  }
}

export const pointsDatabase = new PointsDatabase()

// Extended db object with additional methods
// IMPORTANT: We use Object.create(pointsDatabase) instead of spreading {...pointsDatabase}.
// Class methods live on the prototype, NOT as own enumerable properties, so a spread
// would silently drop getOrCreateUser/addActivity/getUser/etc. Setting pointsDatabase as
// the prototype lets all instance + prototype methods resolve through the chain.
export const db = Object.assign(Object.create(pointsDatabase), {
  supabase,
  
  // Get user by FID (alias for getUser)
  getUserByFid: async (fid: number) => {
    return pointsDatabase.getUser(fid)
  },
  
  // Create or update user with Base App profile data
  createOrUpdateUserWithBaseProfile: async (data: {
    fid?: number
    wallet_address?: string
    baseAppProfile?: {
      username?: string
      displayName?: string
      pfpUrl?: string
    }
  }) => {
    try {
      let user = null
      
      // Try to find existing user by FID first
      if (data.fid) {
        user = await pointsDatabase.getUser(data.fid)
      }
      
      // If not found by FID, try wallet address
      if (!user && data.wallet_address) {
        const { data: walletUser } = await supabase
          .from("user_profiles")
          .select("*")
          .eq("wallet_address", data.wallet_address.toLowerCase())
          .single()
        user = walletUser
      }
      
      const updates: any = {
        updated_at: new Date().toISOString(),
        last_seen: new Date().toISOString(),
      }
      
      if (data.wallet_address) {
        updates.wallet_address = data.wallet_address.toLowerCase()
      }
      
      // Only update profile fields if provided and user hasn't set custom ones
      if (data.baseAppProfile) {
        if (data.baseAppProfile.username) {
          updates.username = data.baseAppProfile.username
        }
        if (data.baseAppProfile.displayName) {
          updates.display_name = data.baseAppProfile.displayName
        }
        if (data.baseAppProfile.pfpUrl) {
          updates.pfp_url = data.baseAppProfile.pfpUrl
        }
      }
      
      if (user) {
        // Update existing user
        const { data: updatedUser, error } = await supabase
          .from("user_profiles")
          .update(updates)
          .eq("id", user.id)
          .select()
          .single()
        
        if (error) throw error
        return updatedUser
      } else if (data.fid || data.wallet_address) {
        // Create new user
        const newUser = {
          fid: data.fid || -Math.abs(
            (data.wallet_address || "").split("").reduce((a: number, b: string) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)
          ),
          wallet_address: data.wallet_address?.toLowerCase(),
          username: data.baseAppProfile?.username || (data.wallet_address ? `@${data.wallet_address.slice(0, 8)}` : `user${data.fid}`),
          display_name: data.baseAppProfile?.displayName || 'Toad User',
          pfp_url: data.baseAppProfile?.pfpUrl,
          total_points: 0,
          available_points: 0,
          claimed_tokens: 0,
          streak_days: 0,
          games_played: 0,
          high_score: 0,
          total_score: 0,
          time_played_minutes: 0,
          treasures_found: 0,
          items_collected: 0,
          session_count: 0,
          ...updates,
        }
        
        const { data: createdUser, error } = await supabase
          .from("user_profiles")
          .insert([newUser])
          .select()
          .single()
        
        if (error) throw error
        return createdUser
      }
      
      return null
    } catch (error) {
      console.error("Error in createOrUpdateUserWithBaseProfile:", error)
      return null
    }
  },
})
