import { type NextRequest, NextResponse } from "next/server"
import { ethers } from "ethers"
import { fetchTobyworldNfts } from "@/lib/tobyworld-nfts"

/**
 * GET /api/nfts?address=0x...
 *
 * Returns the connected wallet's holdings across the TobyWorld NFT collections
 * (Lore, Taboshi Seeds, Canonical Lore Land Deeds) with images and traits.
 */
export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get("address")?.trim() ?? ""

  if (!ethers.isAddress(address)) {
    return NextResponse.json({ error: "A valid wallet address is required." }, { status: 400 })
  }

  try {
    const result = await fetchTobyworldNfts(address)
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" },
    })
  } catch (error) {
    console.error("[v0] /api/nfts failed:", error)
    return NextResponse.json({ error: "Could not load NFT holdings right now." }, { status: 502 })
  }
}
