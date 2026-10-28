import { type NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/database"

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json()
    const { walletAddress, baseAppProfile, fid } = body

    if (!walletAddress && !fid) {
      return NextResponse.json({ error: "Wallet address or FID required" }, { status: 400 })
    }

    console.log("🎯 Updating user profile with Base App data:", { walletAddress, baseAppProfile })

    // Update user profile with Base App data
    const updatedUser = await db.createOrUpdateUserWithBaseProfile({
      fid: fid ? Number.parseInt(fid) : undefined,
      wallet_address: walletAddress,
      baseAppProfile: baseAppProfile,
    })

    if (updatedUser) {
      console.log("✅ User profile updated with Base App data")
      return NextResponse.json({
        success: true,
        user: updatedUser,
        message: "Profile updated with Base App data",
      })
    } else {
      return NextResponse.json({ error: "Failed to update profile" }, { status: 500 })
    }
  } catch (error) {
    console.error("Profile update error:", error)
    return NextResponse.json(
      {
        error: "Failed to update profile",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const walletAddress = searchParams.get("walletAddress")
    const fid = searchParams.get("fid")

    if (!walletAddress && !fid) {
      return NextResponse.json({ error: "Wallet address or FID required" }, { status: 400 })
    }

    let user = null
    if (fid) {
      user = await db.getUserByFid(Number.parseInt(fid))
    } else if (walletAddress) {
      // Find user by wallet address
      // maybeSingle() avoids a 406/PGRST116 error when the wallet has no profile yet (common case)
      const { data } = await db.supabase
        .from("user_profiles")
        .select("*")
        .eq("wallet_address", walletAddress)
        .maybeSingle()
      user = data
    }

    if (user) {
      return NextResponse.json({
        success: true,
        user: user,
      })
    } else {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }
  } catch (error) {
    console.error("Profile fetch error:", error)
    return NextResponse.json(
      {
        error: "Failed to fetch profile",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}
