import type { NextRequest } from "next/server"
import { claimOgImageResponse } from "@/lib/claim-og-image"

export const runtime = "nodejs"

/**
 * Legacy share-card URL. New shares point crawlers at /share/claim/og so
 * robots.txt can keep /api/ closed; this route stays for already-shared links.
 *
 * GET /api/claim-image?symbol=TOBY&amount=1234.5&usd=0.17
 */
export async function GET(request: NextRequest) {
  return claimOgImageResponse(request)
}
