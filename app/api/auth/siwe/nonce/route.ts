import { type NextRequest, NextResponse } from "next/server"
import { createSIWEMessage, formatSIWEMessage, generateNonce } from "@/lib/siwe-utils"

/**
 * GET /api/auth/siwe/nonce
 * Returns a fresh nonce for SIWE signing
 */
export async function GET(request: NextRequest) {
  try {
    const nonce = generateNonce()

    return NextResponse.json({
      success: true,
      nonce,
      message: {
        domain: new URL(process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000").hostname,
        statement: "Sign in to Bushido Toad Tracker and claim elemental tokens.",
        uri: process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000",
        version: "1",
        chainId: 8453, // Base
      },
    })
  } catch (error) {
    console.error("[v0] Error generating nonce:", error)
    return NextResponse.json({ error: "Failed to generate nonce" }, { status: 500 })
  }
}
