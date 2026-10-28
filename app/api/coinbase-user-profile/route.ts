import { type NextRequest, NextResponse } from "next/server"

export async function POST(request: NextRequest) {
  try {
    const { address } = await request.json()

    if (!address) {
      return NextResponse.json({ error: "Address required" }, { status: 400 })
    }

    console.log(`🔍 Fetching Coinbase profile for address: ${address}`)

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
            console.log(`✅ Coinbase profile found for ${address}`)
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
          console.log(`✅ Base name found for ${address}: ${baseNameData.name}`)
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
          console.log(`✅ ENS name found for ${address}: ${ensData.name}`)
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

    console.log(`⚠️ No profile data found for address: ${address}`)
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
