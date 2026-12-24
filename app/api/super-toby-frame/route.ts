import { NextResponse } from "next/server"
import {
  REMIX_EMBED_URL,
  extractGameFrameUrl,
  isAllowedGameFrameUrl,
} from "@/lib/remix-game-bridge"

export const dynamic = "force-dynamic"

/**
 * Resolve the current playable Super Toby frame. The remix.gg embed page is the
 * stable public URL; the nested game-frame URL changes when the creator publishes
 * a new Remix version.
 */
export async function GET() {
  try {
    const response = await fetch(REMIX_EMBED_URL, {
      headers: { Accept: "text/html" },
      cache: "no-store",
    })
    if (!response.ok) {
      return NextResponse.json({ error: "Could not load the Super Toby embed." }, { status: 502 })
    }
    const html = await response.text()
    const frameUrl = extractGameFrameUrl(html)
    if (!frameUrl || !isAllowedGameFrameUrl(frameUrl)) {
      return NextResponse.json({ error: "Could not find the Super Toby game frame." }, { status: 502 })
    }
    return NextResponse.json({
      success: true,
      frameUrl,
      embedUrl: REMIX_EMBED_URL,
    })
  } catch (error) {
    console.error("[super-toby-frame]", error)
    return NextResponse.json({ error: "Could not load the Super Toby game frame." }, { status: 502 })
  }
}
