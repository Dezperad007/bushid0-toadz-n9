import { type NextRequest, NextResponse } from "next/server"
import { RARITY_COLLECTIONS, getIndexRun, runIndexBatch } from "@/lib/nft-rarity"
import type { NftCollectionKey } from "@/lib/tobyworld-nfts"

export const maxDuration = 60

function parseCollection(value: string | null): NftCollectionKey | null {
  const key = (value ?? "").toUpperCase() as NftCollectionKey
  return RARITY_COLLECTIONS.includes(key) ? key : null
}

/** GET /api/nfts/rarity — index status for every rarity-tracked collection. */
export async function GET() {
  try {
    const runs = await Promise.all(RARITY_COLLECTIONS.map((c) => getIndexRun(c)))
    return NextResponse.json({
      runs: Object.fromEntries(RARITY_COLLECTIONS.map((c, i) => [c, runs[i]])),
    })
  } catch (error) {
    console.error("[v0] /api/nfts/rarity GET failed:", error)
    return NextResponse.json({ error: "Could not read the rarity index." }, { status: 502 })
  }
}

/**
 * POST /api/nfts/rarity?collection=DEEDS — advance the index by one time-budgeted
 * batch. Clients poll this while status is "running".
 */
export async function POST(request: NextRequest) {
  const collection = parseCollection(request.nextUrl.searchParams.get("collection"))
  if (!collection) {
    return NextResponse.json({ error: `collection must be one of ${RARITY_COLLECTIONS.join(", ")}` }, { status: 400 })
  }
  try {
    // Soft budget: the deadline is checked between batches, and one slow IPFS
    // batch can add ~15s, so stay well under maxDuration.
    const force = request.nextUrl.searchParams.get("force") === "1"
    const run = await runIndexBatch(collection, 30_000, { force })
    return NextResponse.json({ run })
  } catch (error) {
    console.error("[v0] /api/nfts/rarity POST failed:", error)
    return NextResponse.json({ error: "Rarity indexing failed." }, { status: 502 })
  }
}
