interface BaseAppProfile {
  username?: string
  displayName?: string
  pfpUrl?: string
  baseName?: string
  ensName?: string
}

class BaseAppProfileService {
  private cache = new Map<string, BaseAppProfile>()
  private cacheExpiry = new Map<string, number>()
  private readonly CACHE_DURATION = 5 * 60 * 1000 // 5 minutes

  async fetchBaseAppProfile(address: string): Promise<BaseAppProfile | null> {
    try {
      // Check cache first
      const cached = this.getCachedProfile(address)
      if (cached) {
        return cached
      }

      console.log(`🔍 Fetching Base App profile for address: ${address}`)

      // Method 1: Try Coinbase Developer Platform API
      const coinbaseProfile = await this.fetchCoinbaseProfile(address)
      if (coinbaseProfile) {
        this.setCachedProfile(address, coinbaseProfile)
        return coinbaseProfile
      }

      // Method 2: Try Base Names API
      const baseNameProfile = await this.fetchBaseNameProfile(address)
      if (baseNameProfile) {
        this.setCachedProfile(address, baseNameProfile)
        return baseNameProfile
      }

      // Method 3: Try ENS resolution
      const ensProfile = await this.fetchENSProfile(address)
      if (ensProfile) {
        this.setCachedProfile(address, ensProfile)
        return ensProfile
      }

      console.log(`⚠️ No profile data found for address: ${address}`)
      return null
    } catch (error) {
      console.error(`❌ Error fetching Base App profile for ${address}:`, error)
      return null
    }
  }

  private async fetchCoinbaseProfile(address: string): Promise<BaseAppProfile | null> {
    try {
      // This would use Coinbase's actual API - placeholder for now
      const response = await fetch(`/api/coinbase-user-profile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address }),
      })

      if (response.ok) {
        const data = await response.json()
        if (data.username || data.avatar) {
          return {
            username: data.username,
            displayName: data.displayName || data.username,
            pfpUrl: data.avatar,
            baseName: data.baseName,
            ensName: data.ensName,
          }
        }
      }
    } catch (error) {
      console.warn("Coinbase profile fetch failed:", error)
    }
    return null
  }

  private async fetchBaseNameProfile(address: string): Promise<BaseAppProfile | null> {
    try {
      // Base Names API integration
      const response = await fetch(`https://api.basename.app/v1/name/${address}`)
      if (response.ok) {
        const data = await response.json()
        if (data.name) {
          return {
            baseName: data.name,
            username: data.name,
            displayName: data.name,
          }
        }
      }
    } catch (error) {
      console.warn("Base Names fetch failed:", error)
    }
    return null
  }

  private async fetchENSProfile(address: string): Promise<BaseAppProfile | null> {
    try {
      // ENS resolution
      const response = await fetch(`https://api.ensideas.com/ens/resolve/${address}`)
      if (response.ok) {
        const data = await response.json()
        if (data.name) {
          return {
            ensName: data.name,
            username: data.name,
            displayName: data.name,
            pfpUrl: data.avatar,
          }
        }
      }
    } catch (error) {
      console.warn("ENS fetch failed:", error)
    }
    return null
  }

  async batchFetchProfiles(addresses: string[]): Promise<Map<string, BaseAppProfile>> {
    const results = new Map<string, BaseAppProfile>()

    // Normalize addresses to lowercase for consistent lookups
    const normalizedAddresses = addresses.map(a => a?.toLowerCase()).filter(Boolean) as string[]

    // Process in batches to avoid rate limiting
    const batchSize = 5
    for (let i = 0; i < normalizedAddresses.length; i += batchSize) {
      const batch = normalizedAddresses.slice(i, i + batchSize)

      const batchPromises = batch.map(async (address) => {
        const profile = await this.fetchBaseAppProfile(address)
        if (profile) {
          // Store with lowercase key for consistent lookups
          results.set(address.toLowerCase(), profile)
        }
      })

      await Promise.allSettled(batchPromises)

      // Small delay between batches
      if (i + batchSize < addresses.length) {
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    }

    return results
  }

  private getCachedProfile(address: string): BaseAppProfile | null {
    const expiry = this.cacheExpiry.get(address)
    if (expiry && Date.now() < expiry) {
      return this.cache.get(address) || null
    }

    // Clean up expired cache
    this.cache.delete(address)
    this.cacheExpiry.delete(address)
    return null
  }

  private setCachedProfile(address: string, profile: BaseAppProfile): void {
    this.cache.set(address, profile)
    this.cacheExpiry.set(address, Date.now() + this.CACHE_DURATION)
  }
}

export const baseAppProfileService = new BaseAppProfileService()
