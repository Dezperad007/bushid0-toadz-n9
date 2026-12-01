/**
 * KyberSwap Aggregator client (Base).
 *
 * Replaces the previous 0x v1 integration, which was dead: the
 * `base.api.0x.org/swap/v1/quote` endpoint returns HTTP 404 (0x shut v1 down)
 * and it required a `ZEROX_API_KEY` that was never configured. No swap could
 * ever execute.
 *
 * KyberSwap needs no API key and returns real executable calldata.
 */

import { isPinnedRouter, KYBER_ROUTER_BASE } from './swap-limits'

const BASE_URL = 'https://aggregator-api.kyberswap.com/base/api/v1'
const SOURCE = 'bushido-toadz'

/**
 * Platform fee is disabled: agent swaps route 100% of the input to the user.
 * Kept as a constant so the fee path can be re-enabled without touching callers.
 */
export const FEE_BPS = 0
export const FEE_RECEIVER = ''

export type RouteSummary = Record<string, unknown> & {
  tokenIn: string
  tokenOut: string
  amountIn: string
  amountInUsd: string
  amountOut: string
  amountOutUsd: string
  gas: string
  gasUsd: string
  extraFee?: { feeAmount?: string; chargeFeeBy?: string; isInBps?: boolean; feeReceiver?: string }
  route?: unknown[][]
}

export type QuoteResult = {
  routeSummary: RouteSummary
  routerAddress: string
  amountIn: string
  amountOut: string
  amountInUsd: number
  amountOutUsd: number
  gas: string
  gasUsd: number
  /** Negative = value lost to slippage/fees, in percent. */
  priceImpactPct: number | null
  /** Human-readable hop path, e.g. ["ETH", "WETH", "TOBY"]. */
  hops: number
  feeBps: number
  feeReceiver: string
}

export type BuiltSwap = {
  to: string
  data: string
  value: string
  gas: string
  amountIn: string
  amountOut: string
  /** Router-enforced floor after slippage. */
  minAmountOut: string
  routerAddress: string
}

class KyberError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message)
    this.name = 'KyberError'
  }
}

function normalizeError(code: number | undefined, message: string | undefined): string {
  const m = (message ?? '').toLowerCase()
  if (m.includes('no route') || m.includes('not found route') || m.includes('insufficient liquidity')) {
    return 'No swap route exists for this pair. The token may have no liquidity on Base.'
  }
  if (m.includes('amount') && m.includes('small')) {
    return 'Amount is too small to route. Try a larger amount.'
  }
  if (code === 4008 || m.includes('invalid token')) {
    return 'One of the token addresses is not a valid Base token.'
  }
  return message || 'The swap router returned an unexpected error.'
}

/**
 * Fetch an executable route.
 *
 * @param applyFee when false (treasury sweeps), no platform fee is charged.
 */
export async function getRoute(params: {
  tokenIn: string
  tokenOut: string
  amountIn: string
  applyFee?: boolean
}): Promise<QuoteResult> {
  const { tokenIn, tokenOut, amountIn, applyFee = true } = params

  if (BigInt(amountIn) <= 0n) throw new KyberError('Amount must be greater than zero.')

  const qs = new URLSearchParams({
    tokenIn,
    tokenOut,
    amountIn,
    source: SOURCE,
  })

  // Fee on the input token: ETH-in swaps therefore pay the fee in ETH.
  const feeOn = applyFee && FEE_BPS > 0 && Boolean(FEE_RECEIVER)
  if (feeOn) {
    qs.set('feeAmount', String(FEE_BPS))
    qs.set('chargeFeeBy', 'currency_in')
    qs.set('isInBps', 'true')
    qs.set('feeReceiver', FEE_RECEIVER)
  }

  let json: any
  try {
    const res = await fetch(`${BASE_URL}/routes?${qs.toString()}`, {
      headers: { 'x-client-id': SOURCE },
      cache: 'no-store',
    })
    json = await res.json()
  } catch (err) {
    throw new KyberError('Could not reach the swap router. Please try again.')
  }

  if (json?.code !== 0 || !json?.data?.routeSummary) {
    throw new KyberError(normalizeError(json?.code, json?.message), json?.code)
  }

  if (!isPinnedRouter(json.data.routerAddress)) {
    throw new KyberError('The swap router answered with an unknown contract. Refusing to continue.')
  }
  const rs = json.data.routeSummary as RouteSummary
  if (!rs.amountOut || BigInt(rs.amountOut) <= 0n) {
    throw new KyberError('Route returned zero output. Refusing to continue.')
  }

  const amountInUsd = Number(rs.amountInUsd) || 0
  const amountOutUsd = Number(rs.amountOutUsd) || 0

  // Only meaningful when both USD legs are priced. Thin pools return stale or
  // nonsensical USD marking, so callers must treat this as indicative only.
  const priceImpactPct =
    amountInUsd > 0 && amountOutUsd > 0 ? ((amountOutUsd - amountInUsd) / amountInUsd) * 100 : null

  return {
    routeSummary: rs,
    routerAddress: KYBER_ROUTER_BASE,
    amountIn: rs.amountIn,
    amountOut: rs.amountOut,
    amountInUsd,
    amountOutUsd,
    gas: rs.gas,
    gasUsd: Number(rs.gasUsd) || 0,
    priceImpactPct,
    hops: Array.isArray(rs.route) ? rs.route.length : 0,
    feeBps: feeOn ? FEE_BPS : 0,
    feeReceiver: feeOn ? FEE_RECEIVER : '',
  }
}

/**
 * Turn a route into signable calldata.
 *
 * @param slippageBps 100 = 1%. Never pass 0.
 */
export async function buildSwap(params: {
  routeSummary: RouteSummary
  sender: string
  recipient?: string
  slippageBps?: number
}): Promise<BuiltSwap> {
  const { routeSummary, sender, slippageBps = 100 } = params
  const recipient = params.recipient ?? sender

  if (!slippageBps || slippageBps <= 0) {
    throw new KyberError('Slippage tolerance must be greater than zero.')
  }

  let json: any
  try {
    const res = await fetch(`${BASE_URL}/route/build`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': SOURCE },
      cache: 'no-store',
      body: JSON.stringify({
        routeSummary,
        sender,
        recipient,
        slippageTolerance: slippageBps,
        source: SOURCE,
      }),
    })
    json = await res.json()
  } catch {
    throw new KyberError('Could not build the swap transaction. Please try again.')
  }

  if (json?.code !== 0 || !json?.data?.data) {
    throw new KyberError(normalizeError(json?.code, json?.message), json?.code)
  }

  const d = json.data
  if (!isPinnedRouter(d.routerAddress)) {
    throw new KyberError('The swap router answered with an unknown contract. Refusing to continue.')
  }
  return {
    to: KYBER_ROUTER_BASE,
    data: d.data,
    value: BigInt(d.transactionValue ?? '0').toString(),
    gas: String(d.gas ?? ''),
    amountIn: d.amountIn,
    amountOut: d.amountOut,
    minAmountOut: d.amountOut
      ? ((BigInt(d.amountOut) * BigInt(10_000 - slippageBps)) / 10_000n).toString()
      : '0',
    routerAddress: KYBER_ROUTER_BASE,
  }
}

export { KyberError }
