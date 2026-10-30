import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"

export async function POST(request: NextRequest) {
  try {
    const __jb4 = await parseJsonBody(request)
    if (!__jb4.ok) return badJsonResponse()
    const { address } = __jb4.data

    if (!address) {
      return NextResponse.json({ error: "Address required" }, { status: 400 })
    }

    // Proxy request to Base Names API to avoid CORS
    const response = await fetch(`https://api.basename.app/v1/name/${address}`, {
      headers: {
        "User-Agent": "ToadTracker/1.0",
      },
    })

    if (response.ok) {
      const data = await response.json()
      return NextResponse.json(data)
    } else {
      return NextResponse.json({ error: "Base Names API error" }, { status: response.status })
    }
  } catch (error) {
    console.error("Base Names proxy error:", error)
    return NextResponse.json({ error: "Proxy request failed" }, { status: 500 })
  }
}
