import { type NextRequest, NextResponse } from 'next/server'
import { searchTokens, getTokenInfo, getTrendingTokens, getFavoriteTokens } from '@/lib/token-data'
import { isAddress } from '@/lib/base-tokens'
import { limitRoute } from '@/lib/route-rate-limit'

export const maxDuration = 30

/**
 * Live Base token discovery.
 *
 *   GET /api/tokens/search?q=brett        -> search by symbol/name
 *   GET /api/tokens/search?q=0xabc...     -> resolve by contract address
 *   GET /api/tokens/search?trending=1     -> what's moving on Base
 *   GET /api/tokens/search?favorites=1    -> curated favorites w/ live prices
 */
export async function GET(req: NextRequest) {
  const limited = await limitRoute(req, 'tokens-search')
  if (limited) return limited
  const sp = req.nextUrl.searchParams
  const q = (sp.get('q') ?? '').trim()
  const limit = Math.min(Math.max(Number(sp.get('limit') ?? 8) || 8, 1), 20)

  try {
    if (sp.get('trending')) {
      return NextResponse.json({ tokens: await getTrendingTokens(limit) })
    }
    if (sp.get('favorites')) {
      return NextResponse.json({ tokens: await getFavoriteTokens() })
    }
    if (!q) {
      return NextResponse.json({ tokens: [], error: 'Provide a ?q= search term.' }, { status: 400 })
    }

    if (isAddress(q)) {
      const info = await getTokenInfo(q)
      if (!info) {
        return NextResponse.json(
          { tokens: [], error: 'That address is not a valid ERC-20 token on Base.' },
          { status: 404 },
        )
      }
      return NextResponse.json({ tokens: [info] })
    }

    return NextResponse.json({ tokens: await searchTokens(q, limit) })
  } catch (err) {
    console.error('[v0] token search failed:', err)
    return NextResponse.json({ tokens: [], error: 'Token search is temporarily unavailable.' }, { status: 502 })
  }
}
