import { type NextRequest, NextResponse } from "next/server"

/**
 * GET /api/nfts/image?cid=<ipfs path>
 *
 * Same-origin proxy for NFT artwork. Public IPFS gateways are blocked or
 * throttled inside several embedded webviews (Farcaster / Base App / corporate
 * networks), so images loaded directly from them never render. Fetching
 * server-side and streaming through our own origin sidesteps that and lets us
 * fail over between gateways.
 */

const GATEWAYS = ["https://ipfs.io/ipfs/", "https://cloudflare-ipfs.com/ipfs/", "https://gateway.pinata.cloud/ipfs/"]

// CIDv0 (Qm...) or CIDv1 (b...), optionally followed by a path.
const CID_PATH = /^[A-Za-z0-9]{46,}(?:\/[A-Za-z0-9._~!$&'()*+,;=:@%-]+)*$/

const MAX_BYTES = 15 * 1024 * 1024

export async function GET(request: NextRequest) {
  const cid = request.nextUrl.searchParams.get("cid")?.trim() ?? ""
  if (!CID_PATH.test(cid)) {
    return NextResponse.json({ error: "Invalid IPFS reference." }, { status: 400 })
  }

  let lastStatus = 502
  for (const gateway of GATEWAYS) {
    try {
      const upstream = await fetch(`${gateway}${cid}`, {
        headers: { Accept: "image/*" },
        signal: AbortSignal.timeout(12_000),
        next: { revalidate: 86_400 },
      })
      if (!upstream.ok || !upstream.body) {
        lastStatus = upstream.status
        continue
      }
      const contentType = upstream.headers.get("content-type") ?? "application/octet-stream"
      if (!contentType.startsWith("image/")) {
        lastStatus = 415
        continue
      }
      const length = Number(upstream.headers.get("content-length") ?? 0)
      if (length > MAX_BYTES) {
        return NextResponse.json({ error: "Image too large." }, { status: 413 })
      }
      return new NextResponse(upstream.body, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=86400, s-maxage=604800, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      })
    } catch {
      // try the next gateway
    }
  }
  return NextResponse.json({ error: "Image unavailable." }, { status: lastStatus >= 400 ? lastStatus : 502 })
}
