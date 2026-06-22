import { type NextRequest, NextResponse } from "next/server"
import { readFileSync } from "fs"
import { join } from "path"

// Serve the app icon with explicit Content-Type and cache headers
// This ensures Base app, Farcaster, and other scrapers can read the icon properly
export async function GET(request: NextRequest) {
  try {
    const iconPath = join(process.cwd(), "public", "bushido-toad-app-icon.png")
    const iconBuffer = readFileSync(iconPath)

    return new NextResponse(iconBuffer, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": iconBuffer.length.toString(),
        "Cache-Control": "public, max-age=86400, immutable",
        "Access-Control-Allow-Origin": "*",
      },
    })
  } catch (error) {
    console.error("Error serving app icon:", error)
    return new NextResponse(null, { status: 404 })
  }
}
