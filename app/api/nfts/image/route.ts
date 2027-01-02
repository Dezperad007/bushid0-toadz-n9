import { type NextRequest, NextResponse } from "next/server"
import { IPFS_GATEWAYS } from "@/lib/tobyworld-nfts"
import {
  IMAGE_PROXY_SECURITY_HEADERS,
  fetchSafeWithRedirects,
  isSafeGatewayRedirectUrl,
  readResponseBytesLimited,
  sniffRasterImageType,
} from "@/lib/image-proxy-safety"

/**
 * GET /api/nfts/image?cid=<ipfs path>
 *
 * Same-origin proxy for NFT artwork. Public IPFS gateways are blocked or
 * throttled inside several embedded webviews (Farcaster / Base App / corporate
 * networks), so images loaded directly from them never render. Fetching
 * server-side and streaming through our own origin sidesteps that and lets us
 * fail over between gateways.
 *
 * SECURITY: Allowlists raster formats (PNG, JPEG, WebP, GIF, AVIF) strictly via
 * magic-byte sniffing and rejects SVG/HTML/XML to prevent same-origin XSS.
 */

// CIDv0 (Qm...) or CIDv1 (b...), optionally followed by a path.
const CID_PATH = /^[A-Za-z0-9]{46,}(?:\/[A-Za-z0-9._~!$&'()*+,;=:@%-]+)*$/

const MAX_BYTES = 15 * 1024 * 1024

export async function GET(request: NextRequest) {
  const cid = request.nextUrl.searchParams.get("cid")?.trim() ?? ""
  if (!CID_PATH.test(cid)) {
    return NextResponse.json({ error: "Invalid IPFS reference." }, { status: 400 })
  }

  let lastStatus = 502
  for (const gateway of IPFS_GATEWAYS) {
    try {
      const fetched = await fetchSafeWithRedirects(`${gateway}${cid}`, {
        validateUrl: isSafeGatewayRedirectUrl,
        maxHops: 2,
        init: {
          headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif" },
          signal: AbortSignal.timeout(25_000),
        },
      })
      if (!fetched.ok) {
        lastStatus = fetched.reason === "unsafe_url" ? 403 : 502
        continue
      }
      const upstream = fetched.response
      if (!upstream.ok) {
        lastStatus = upstream.status
        continue
      }

      const declaredType = (upstream.headers.get("content-type") ?? "").toLowerCase()
      if (declaredType.includes("svg")) {
        lastStatus = 415
        continue
      }

      const bytes = await readResponseBytesLimited(upstream, MAX_BYTES)
      if (bytes === "too_large") {
        return NextResponse.json({ error: "Image too large." }, { status: 413 })
      }
      if (bytes.length === 0) {
        lastStatus = 502
        continue
      }

      // Always determine Content-Type from raster magic bytes; never trust upstream
      // Content-Type headers and never serve SVG inline on this origin.
      const rasterType = sniffRasterImageType(bytes)
      if (!rasterType) {
        lastStatus = 415
        continue
      }

      return new NextResponse(bytes, {
        status: 200,
        headers: {
          "Content-Type": rasterType,
          "Cache-Control": "public, max-age=86400, s-maxage=604800, immutable",
          ...IMAGE_PROXY_SECURITY_HEADERS,
        },
      })
    } catch {
      // try the next gateway
    }
  }
  return NextResponse.json({ error: "Image unavailable." }, { status: lastStatus >= 400 ? lastStatus : 502 })
}
