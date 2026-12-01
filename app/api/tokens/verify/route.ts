import { type NextRequest, NextResponse } from 'next/server'
import { getListings, cmcConfigured } from '@/lib/token-verification'
import { limitRoute } from '@/lib/route-rate-limit'

export const maxDuration = 30

/** GET /api/tokens/verify?addresses=0x..,0x.. -> per-source listing status (cached). */
export async function GET(req: NextRequest) {
  const limited = await limitRoute(req, 'tokens-verify')
  if (limited) return limited
  const raw = req.nextUrl.searchParams.get('addresses') ?? ''
  const listings = await getListings(raw.split(','))
  return NextResponse.json(
    { listings, sources: { coinbase: true, coingecko: true, dexscreener: true, cmc: cmcConfigured() } },
    { headers: { 'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=3600' } },
  )
}
