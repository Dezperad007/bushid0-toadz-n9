import { NextResponse } from "next/server"
import { readFile } from "fs/promises"
import { join } from "path"

export async function GET() {
  try {
    const imagePath = join(process.cwd(), "public", "bushido-toad-tracker-og.jpg")
    const imageBuffer = await readFile(imagePath)

    return new NextResponse(imageBuffer, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=86400",
      },
    })
  } catch (error) {
    console.error("OG image error:", error)
    // Redirect to the static file as fallback
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushid0toadtracker.vercel.app"
    return NextResponse.redirect(`${baseUrl}/bushido-toad-tracker-og.jpg`)
  }
}
