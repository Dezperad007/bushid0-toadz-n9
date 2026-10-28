import { type NextRequest, NextResponse } from "next/server"
import { readFile } from "node:fs/promises"
import path from "node:path"

const SHARE_IMAGE_PATH = path.join(process.cwd(), "public", "bushido-toad-tracker-og.jpg")

export async function GET(_request: NextRequest) {
  try {
    const imageBuffer = await readFile(SHARE_IMAGE_PATH)

    return new NextResponse(imageBuffer, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=60",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    })
  } catch (error) {
    console.error("Cast share image error:", error)

    return new NextResponse("Image not found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain",
      },
    })
  }
}

export async function OPTIONS(_request: NextRequest) {
  return new NextResponse(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  })
}
