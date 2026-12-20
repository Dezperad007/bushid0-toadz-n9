import type { NextRequest } from "next/server"
import { claimOgImageResponse } from "@/lib/claim-og-image"

export const runtime = "nodejs"

/**
 * Public Open Graph / Twitter card image for a rune claim.
 * Lives outside /api/ so social crawlers can fetch it.
 *
 * GET /share/claim/og?symbol=TOBY&amount=12.345&usd=0.170
 */
export async function GET(request: NextRequest) {
  return claimOgImageResponse(request)
}
