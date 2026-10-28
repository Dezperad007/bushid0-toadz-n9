import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Resolves a wallet address or FID to the user's actual FID in user_profiles
// This handles the case where a user's Coinbase/Base wallet differs from their Farcaster wallet
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const fid = searchParams.get("fid")
    const wallet = searchParams.get("wallet")

    if (!fid && !wallet) {
      return NextResponse.json({ error: "fid or wallet required" }, { status: 400 })
    }

    // Try FID first (most reliable)
    if (fid) {
      const { data } = await supabase
        .from("user_profiles")
        .select("fid, wallet_address, display_name")
        .eq("fid", Number(fid))
        .single()

      if (data) {
        return NextResponse.json({
          fid: data.fid,
          walletAddress: data.wallet_address,
          displayName: data.display_name,
        })
      }
    }

    // Try wallet address with case-insensitive matching across BOTH wallet fields
    if (wallet) {
      // Check wallet_address
      const { data: walletMatch } = await supabase
        .from("user_profiles")
        .select("fid, wallet_address, display_name")
        .filter("wallet_address", "ilike", wallet)
        .single()

      if (walletMatch) {
        return NextResponse.json({
          fid: walletMatch.fid,
          walletAddress: walletMatch.wallet_address,
          displayName: walletMatch.display_name,
        })
      }

      // Check custody_address
      const { data: custodyMatch } = await supabase
        .from("user_profiles")
        .select("fid, wallet_address, display_name")
        .filter("custody_address", "ilike", wallet)
        .single()

      if (custodyMatch) {
        return NextResponse.json({
          fid: custodyMatch.fid,
          walletAddress: custodyMatch.wallet_address,
          displayName: custodyMatch.display_name,
        })
      }
    }

    return NextResponse.json({ fid: null, walletAddress: null, displayName: null })
  } catch (error) {
    console.error("Resolve identity error:", error)
    return NextResponse.json({ error: "Failed to resolve identity" }, { status: 500 })
  }
}
