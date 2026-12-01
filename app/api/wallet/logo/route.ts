import { type NextRequest, NextResponse } from "next/server"
import { limitRoute } from "@/lib/route-rate-limit"
import {
  isSafeLogoUrl,
  isTokenAddress,
  normalizeTokenAddress,
} from "@/lib/token-logos"
import { resolveTokenLogo, sniffImageContentType } from "@/lib/token-logo-resolve"

export const maxDuration = 30

const MAX_BYTES = 1_500_000

function miss(status = 404, source = "miss") {
  return new NextResponse(null, {
    status,
    headers: {
      "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      "X-Logo-Source": source,
    },
  })
}

export async function GET(req: NextRequest) {
  const limited = await limitRoute(req, "wallet-logo")
  if (limited) return limited

  const address = req.nextUrl.searchParams.get("address") || ""
  const wantMeta = req.nextUrl.searchParams.get("meta") === "1"
  if (!isTokenAddress(address)) {
    return NextResponse.json({ error: "invalid_address" }, { status: 400 })
  }

  const result = await resolveTokenLogo(address)
  if (wantMeta) {
    return NextResponse.json(
      { address: normalizeTokenAddress(address), source: result.source, url: result.url },
      { headers: { "Cache-Control": "private, max-age=30", "X-Logo-Source": result.source } },
    )
  }
  if (result.source === "miss" || !result.url) return miss()

  if (result.url.startsWith("/")) {
    if (!result.url.startsWith("/tokens/") || result.url.includes("..") || result.url.includes("\\")) {
      return miss(404, "miss")
    }
    const dest = new URL(result.url, req.nextUrl.origin)
    return NextResponse.redirect(dest, { headers: { "X-Logo-Source": result.source } })
  }
  if (!isSafeLogoUrl(result.url)) return miss(404, "miss")

  try {
    const upstream = await fetch(result.url, {
      headers: { "User-Agent": "BushidoToadz/1.0", Accept: "image/*,*/*;q=0.8" },
      signal: AbortSignal.timeout(8_000),
      redirect: "follow",
    })
    if (!upstream.ok) return miss(404, result.source)
    const declared = upstream.headers.get("content-type") || ""
    if (/text\/html/i.test(declared)) return miss(404, result.source)
    const buf = new Uint8Array(await upstream.arrayBuffer())
    if (buf.length === 0 || buf.length > MAX_BYTES) return miss(404, result.source)
    const type = /^image\//i.test(declared) ? declared.split(";")[0].trim() : sniffImageContentType(buf)
    if (!type) return miss(404, result.source)
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
        "X-Logo-Source": result.source,
      },
    })
  } catch {
    return miss(502, result.source)
  }
}
