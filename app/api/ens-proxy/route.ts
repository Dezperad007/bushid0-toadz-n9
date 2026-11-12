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

    // Proxy request to ENS API to avoid CORS
    const response = await fetch(`https://api.ensideas.com/ens/resolve/${address}`, {
      headers: {
        "User-Agent": "BushidoToadz/1.0",
      },
    })

    if (response.ok) {
      const data = await response.json()
      return NextResponse.json(data)
    } else {
      return NextResponse.json({ error: "ENS API error" }, { status: response.status })
    }
  } catch (error) {
    console.error("ENS proxy error:", error)
    return NextResponse.json({ error: "Proxy request failed" }, { status: 500 })
  }
}
