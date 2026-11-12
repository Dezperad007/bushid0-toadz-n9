import { type NextRequest, NextResponse } from 'next/server'
import { MAX_SLIPPAGE_BPS } from '@/lib/swap-limits'
import { buildSwapTxs, validateBalance, quoteSwap } from '@/lib/swap-service'
import { resolveToken, isAddress, NATIVE_ETH, formatUnits } from '@/lib/base-tokens'
import { getTokenByAddress } from '@/lib/base-tokens'

export const maxDuration = 30

/**
 * Turn a quote into signable calldata.
 *
 * The response contains UNSIGNED transactions only — the user signs them in
 * their own wallet. No private key is ever used or accepted here.
 *
 * Body: { wallet, slippageBps?, routeSummary }
 *   or: { wallet, slippageBps?, sellToken, buyToken, amount }  (re-quotes fresh)
 */
export async function POST(req: NextRequest) {
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const { wallet, slippageBps = 100 } = body ?? {}

  if (!wallet || !isAddress(wallet)) {
    return NextResponse.json({ error: 'A valid wallet address is required.' }, { status: 400 })
  }
  const slippage = Number(slippageBps)
  if (!Number.isFinite(slippage) || slippage <= 0 || slippage > MAX_SLIPPAGE_BPS) {
    return NextResponse.json({ error: `slippageBps must be between 1 and ${MAX_SLIPPAGE_BPS} (${MAX_SLIPPAGE_BPS / 100}%).` }, { status: 400 })
  }

  // Always re-quote when given a pair so the route can't be stale.
  let routeSummary = body.routeSummary
  if (!routeSummary) {
    const { sellToken, buyToken, amount } = body ?? {}
    if (!sellToken || !buyToken || !amount) {
      return NextResponse.json(
        { error: 'Provide either routeSummary, or sellToken + buyToken + amount.' },
        { status: 400 },
      )
    }
    const q = await quoteSwap({ sellToken, buyToken, amount: String(amount) })
    if (!q.ok) return NextResponse.json({ error: q.error }, { status: 400 })
    routeSummary = q.quote.routeSummary
  }

  const tokenIn = String(routeSummary?.tokenIn ?? '')
  const amountIn = String(routeSummary?.amountIn ?? '0')
  if (!tokenIn || amountIn === '0') {
    return NextResponse.json({ error: 'routeSummary is malformed.' }, { status: 400 })
  }

  // Re-validate balance server-side; never trust the client's word for it.
  const isNative = tokenIn.toLowerCase() === NATIVE_ETH.toLowerCase()
  const curated = isNative ? resolveToken('ETH') : getTokenByAddress(tokenIn)
  const sellToken = curated ?? {
    symbol: 'token',
    address: tokenIn,
    decimals: 18,
    isNative: false,
    name: 'token',
  }

  const balanceCheck = await validateBalance({ sellToken, amountRaw: amountIn, wallet })
  if (!balanceCheck.ok) {
    return NextResponse.json({ error: balanceCheck.error }, { status: 400 })
  }

  const built = await buildSwapTxs({ routeSummary, wallet, slippageBps: slippage })
  if (!built.ok) {
    return NextResponse.json({ error: built.error }, { status: 400 })
  }

  const tokenOut = String(routeSummary?.tokenOut ?? '')
  const outMeta = getTokenByAddress(tokenOut)

  return NextResponse.json({
    txs: built.txs,
    needsApproval: built.needsApproval,
    router: built.built.routerAddress,
    amountIn: built.built.amountIn,
    amountOut: built.built.amountOut,
    minAmountOut: built.built.minAmountOut,
    minAmountOutFormatted: outMeta
      ? formatUnits(built.built.minAmountOut, outMeta.decimals)
      : null,
    slippageBps: slippage,
  })
}
