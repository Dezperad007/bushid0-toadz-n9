import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { isEthAddressInput } from "@/lib/address-input"

export async function POST(request: NextRequest) {
  try {
    const __jb4 = await parseJsonBody(request)
    if (!__jb4.ok) return badJsonResponse()
    const { address } = __jb4.data

    if (!isEthAddressInput(address)) {
      return NextResponse.json({ error: "A valid 0x address is required" }, { status: 400 })
    }

    // Proxy request to Base Names API to avoid CORS. api.basename.app no longer resolves (DNS),
    // so fail fast and return "no name" instead of a 500 + error log on every lookup.
    const response = await fetch(`https://api.basename.app/v1/name/${address}`, {
      headers: { "User-Agent": "BushidoToadz/1.0" },
      signal: AbortSignal.timeout(3000),
    }).catch(() => null)
    if (!response) return NextResponse.json({ name: null, unavailable: true })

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
