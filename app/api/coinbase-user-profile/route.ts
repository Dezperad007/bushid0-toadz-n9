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


    // Method 1: Try Coinbase Developer Platform API
    if (process.env.COINBASE_API_KEY && process.env.COINBASE_RPC_URL) {
      try {
        const response = await fetch(`${process.env.COINBASE_RPC_URL}/${address}`, {
          headers: {
            Authorization: `Bearer ${process.env.COINBASE_API_KEY}`,
            "Content-Type": "application/json",
          },
        })

        if (response.ok) {
          const data = await response.json()
          if (data.result) {
            return NextResponse.json({
              username: data.result.username,
              displayName: data.result.displayName || data.result.username,
              avatar: data.result.avatar,
              baseName: data.result.baseName,
              ensName: data.result.ensName,
            })
          }
        }
      } catch (coinbaseError) {
        console.warn("Coinbase API failed:", coinbaseError)
      }
    }

    // Method 2: Try Base Names resolution via our proxy
    try {
      const baseNameResponse = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/api/base-names-proxy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address }),
      })

      if (baseNameResponse.ok) {
        const baseNameData = await baseNameResponse.json()
        if (baseNameData.name) {
          return NextResponse.json({
            username: baseNameData.name,
            displayName: baseNameData.name,
            baseName: baseNameData.name,
          })
        }
      }
    } catch (baseNameError) {
      console.warn("Base Names proxy failed:", baseNameError)
    }

    // Method 3: Try ENS resolution via our proxy
    try {
      const ensResponse = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/api/ens-proxy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address }),
      })

      if (ensResponse.ok) {
        const ensData = await ensResponse.json()
        if (ensData.name) {
          return NextResponse.json({
            username: ensData.name,
            displayName: ensData.name,
            avatar: ensData.avatar,
            ensName: ensData.name,
          })
        }
      }
    } catch (ensError) {
      console.warn("ENS proxy failed:", ensError)
    }

    return NextResponse.json(
      {
        message: "No profile data found",
        address,
      },
      { status: 404 },
    )
  } catch (error) {
    console.error("Coinbase user profile error:", error)
    return NextResponse.json({ error: "Failed to fetch user profile" }, { status: 500 })
  }
}
