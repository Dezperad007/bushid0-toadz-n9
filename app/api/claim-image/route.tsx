import { ImageResponse } from "next/og"
import type { NextRequest } from "next/server"
import { getTokenVisual, formatTokenAmount, formatUsd } from "@/lib/token-visuals"
import { internalOrigin } from "@/lib/internal-url"
import { readFile } from "node:fs/promises"
import { join, normalize } from "node:path"

export const runtime = "nodejs"

/**
 * Static share-cast preview card for a claim. Mirrors the in-app reveal
 * (same artwork, accent color, tagline, and 3-decimal amounts) so the cast
 * embed matches what the user just saw animate.
 *
 * GET /api/claim-image?symbol=TOBY&amount=1234.5&usd=0.17
 */
// Embed the artwork from disk as a data URL. Fetching our own public URL fails
// on protected preview deployments (Deployment Protection 401) and costs a hop
// everywhere; the URL is kept only as a fallback.
async function artSource(imagePath: string, origin: string): Promise<string> {
  try {
    const rel = normalize(imagePath).replace(/^([/\\])+/, "")
    if (!rel.startsWith("..") && rel.toLowerCase().endsWith(".png")) {
      const bytes = await readFile(join(process.cwd(), "public", rel))
      return `data:image/png;base64,${bytes.toString("base64")}`
    }
  } catch {
    /* fall back to the public URL */
  }
  return `${origin}${imagePath}`
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const visual = getTokenVisual(searchParams.get("symbol"))
  const amount = Number.parseFloat(searchParams.get("amount") || "0")
  const usd = Number.parseFloat(searchParams.get("usd") || "0")

  const origin = internalOrigin(request.nextUrl)
  const artUrl = await artSource(visual.image, origin)

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: `radial-gradient(circle at 50% 42%, ${visual.glow} 0%, #001126 55%, #000a17 100%)`,
        fontFamily: "sans-serif",
        position: "relative",
      }}
    >
      {/* Accent frame */}
      <div
        style={{
          position: "absolute",
          top: 24,
          left: 24,
          right: 24,
          bottom: 24,
          border: `4px solid ${visual.accent}`,
          borderRadius: 28,
          opacity: 0.55,
          display: "flex",
        }}
      />

      {/* Artwork with halo */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 300,
          height: 300,
          borderRadius: 300,
          background: `radial-gradient(circle, ${visual.glow} 0%, transparent 68%)`,
        }}
      >
        {/* Framed medallion/card: the source art has an opaque white background,
            so it is presented inside a deliberate frame (matches the in-app reveal). */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 236,
            height: 236,
            overflow: "hidden",
            background: "#ffffff",
            border: `6px solid ${visual.accent}`,
            borderRadius: visual.frame === "circle" ? 236 : 32,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={artUrl || "/placeholder.svg"}
            alt=""
            width={visual.frame === "circle" ? 248 : 236}
            height={visual.frame === "circle" ? 248 : 236}
            style={{ objectFit: visual.frame === "circle" ? "contain" : "cover" }}
          />
        </div>
      </div>

      <div
        style={{
          display: "flex",
          fontSize: 40,
          fontWeight: 700,
          color: visual.accent,
          letterSpacing: 2,
          marginTop: 4,
        }}
      >
        {visual.displayName}
      </div>

      <div style={{ display: "flex", fontSize: 22, color: "#9fb3c8", fontStyle: "italic", marginTop: 6 }}>
        {visual.tagline}
      </div>

      {/* Amount + USD, both to three decimals */}
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 14,
          marginTop: 26,
          padding: "14px 34px",
          borderRadius: 18,
          background: "rgba(255,255,255,0.06)",
          border: `2px solid ${visual.accentSoft}`,
        }}
      >
        <span style={{ fontSize: 56, fontWeight: 800, color: "#ffffff" }}>{formatTokenAmount(amount)}</span>
        <span style={{ fontSize: 28, fontWeight: 700, color: "#cbd5e1" }}>{visual.displayName}</span>
        <span style={{ fontSize: 34, fontWeight: 800, color: visual.accentSoft }}>{formatUsd(usd)}</span>
      </div>

      <div style={{ display: "flex", fontSize: 24, color: "#7f8ea3", marginTop: 30 }}>
        Claimed on Bushido Toadz
      </div>
    </div>,
    { width: 1200, height: 800 },
  )
}
