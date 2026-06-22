import { type NextRequest, NextResponse } from "next/server"

// ============================================================================
// SECURITY: This endpoint is DISABLED to prevent exploitation.
// All claims MUST go through /api/auth/claim which has proper security:
// - Fee transaction verification
// - Rate limiting per FID and wallet
// - Daily claim limits
// - Wallet blocklist
// - Duplicate fee tx prevention
// ============================================================================

export async function POST(request: NextRequest) {
  console.error("[SECURITY] Blocked attempt to use deprecated /api/claim-loot endpoint")
  return NextResponse.json(
    { 
      error: "This endpoint is disabled. Use /api/auth/claim instead.",
      code: "ENDPOINT_DISABLED"
    }, 
    { status: 403 }
  )
}

export async function GET(request: NextRequest) {
  return NextResponse.json({ status: "disabled", message: "Use /api/auth/claim" })
}
