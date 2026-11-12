import { type NextRequest, NextResponse } from "next/server"
import { ethers } from "ethers"
import { MAX_WALLETS_PER_QUERY, fetchTobyworldNfts } from "@/lib/tobyworld-nfts"
import { attachRarity } from "@/lib/nft-rarity"

export const maxDuration = 60

/**
 * GET /api/nfts?address=0x...[,0x...]
 *
 * Returns combined holdings across the TobyWorld NFT collections (Lore,
 * Taboshi Seeds, Taboshi, Land Deeds) for one or more wallets, with images,
 * traits, and rarity where the collection index exists.
 */
export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.getAll("address").flatMap((v) => v.split(","))
  const addresses = [...new Set(raw.map((a) => a.trim().toLowerCase()).filter(Boolean))]

  if (addresses.length === 0 || addresses.some((a) => !ethers.isAddress(a))) {
    return NextResponse.json({ error: "One or more valid wallet addresses are required." }, { status: 400 })
  }
  if (addresses.length > MAX_WALLETS_PER_QUERY) {
    return NextResponse.json({ error: `Up to ${MAX_WALLETS_PER_QUERY} wallets per vault.` }, { status: 400 })
  }

  try {
    const result = await fetchTobyworldNfts(addresses, attachRarity)
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" },
    })
  } catch (error) {
    console.error("[v0] /api/nfts failed:", error)
    return NextResponse.json({ error: "Could not load NFT holdings right now." }, { status: 502 })
  }
}
