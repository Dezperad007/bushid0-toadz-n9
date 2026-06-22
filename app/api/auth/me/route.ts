import { type NextRequest, NextResponse } from "next/server"
import { createClient, Errors } from "@farcaster/quick-auth"

const client = createClient()

// Resolve user information from Farcaster
async function resolveUser(fid: number) {
  try {
    // Get primary Ethereum address
    const addressResponse = await fetch(`https://api.farcaster.xyz/fc/primary-address?fid=${fid}&protocol=ethereum`)

    let primaryAddress: string | undefined

    if (addressResponse.ok) {
      const { result } = await addressResponse.json()
      primaryAddress = result?.address?.address
    }

    // Get user profile from Neynar (if API key available)
    let userProfile: any = {}

    try {
      const neynarResponse = await fetch(`https://api.neynar.com/v2/farcaster/user/bulk?fids=${fid}`, {
        headers: {
          accept: "application/json",
          api_key: process.env.NEYNAR_API_KEY || "NEYNAR_API_DOCS",
        },
      })

      if (neynarResponse.ok) {
        const neynarData = await neynarResponse.json()
        const user = neynarData.users?.[0]

        if (user) {
          userProfile = {
            username: user.username,
            displayName: user.display_name,
            pfpUrl: user.pfp_url,
            bio: user.profile?.bio?.text,
            followerCount: user.follower_count,
            followingCount: user.following_count,
            verifications: user.verifications,
          }
        }
      }
    } catch (neynarError) {
      console.log("Neynar API not available, using basic profile")
    }

    return {
      fid,
      primaryAddress,
      ...userProfile,
      authenticatedAt: new Date().toISOString(),
    }
  } catch (error) {
    console.error("Error resolving user:", error)
    return {
      fid,
      authenticatedAt: new Date().toISOString(),
    }
  }
}

export async function GET(request: NextRequest) {
  try {
    const authorization = request.headers.get("Authorization")

    if (!authorization || !authorization.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Missing or invalid authorization header" }, { status: 401 })
    }

    const token = authorization.split(" ")[1]

    if (!token) {
      return NextResponse.json({ error: "Missing token" }, { status: 401 })
    }

    // Verify the JWT token
    const payload = await client.verifyJwt({
      token,
      domain: process.env.NEXT_PUBLIC_BASE_URL?.replace("https://", "") || "toadtracker.vercel.app",
    })

    // Get user information
    const user = await resolveUser(payload.sub)

    return NextResponse.json(user, {
      headers: {
        "Cache-Control": "private, max-age=300", // 5 minute cache
      },
    })
  } catch (error) {
    console.error("Auth verification error:", error)

    if (error instanceof Errors.InvalidTokenError) {
      return NextResponse.json({ error: "Invalid token" }, { status: 401 })
    }

    return NextResponse.json({ error: "Authentication failed" }, { status: 500 })
  }
}
