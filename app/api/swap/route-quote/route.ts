import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from 'next/server'
import { quoteSwap } from '@/lib/swap-service'
import { limitRoute } from '@/lib/route-rate-limit'

export const maxDuration = 30

/**
 * Real, executable swap quote via KyberSwap.
 *
 *   GET /api/swap/route-quote?sellToken=ETH&buyToken=TOBY&amount=0.01
 *
 * Unlike the legacy /api/swap/quote (which estimated output from DexScreener
 * spot prices and produced something un-executable), this returns an actual
 * route plus the `routeSummary` needed by /api/swap/build.
 */
export async function GET(req: NextRequest) {
  const limited = await limitRoute(req, 'swap-quote')
  if (limited) return limited
  const sp = req.nextUrl.searchParams
  const sellToken = sp.get('sellToken') ?? ''
  const buyToken = sp.get('buyToken') ?? ''
  const amount = sp.get('amount') ?? ''

  if (!sellToken || !buyToken || !amount) {
    return NextResponse.json(
      { error: 'sellToken, buyToken and amount are required.' },
      { status: 400 },
    )
  }

  const result = await quoteSwap({ sellToken, buyToken, amount })
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }

  return NextResponse.json({ quote: result.quote })
}

export async function POST(req: NextRequest) {
  const limited = await limitRoute(req, 'swap-quote')
  if (limited) return limited
  try {
    const __jb37 = await parseJsonBody(req)
    if (!__jb37.ok) return badJsonResponse()
    const body = __jb37.data
    const { sellToken, buyToken, amount } = body ?? {}
    if (!sellToken || !buyToken || !amount) {
      return NextResponse.json({ error: 'sellToken, buyToken and amount are required.' }, { status: 400 })
    }
    const result = await quoteSwap({ sellToken, buyToken, amount: String(amount) })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json({ quote: result.quote })
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }
}
