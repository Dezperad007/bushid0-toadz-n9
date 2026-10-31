/**
 * Shared swap logic used by BOTH the agent tools and the /api/swap routes, so
 * quoting, validation, and safety rails can never drift between them.
 */

import { createPublicClient, http, erc20Abi, type Address } from 'viem'
import { base } from 'viem/chains'
import {
  resolveToken,
  parseUnits,
  formatUnits,
  isAddress,
  toRouterAddress,
  NATIVE_ETH,
  type TokenMeta,
} from './base-tokens'
import { getTokenInfo, searchTokens, LOW_LIQUIDITY_USD, type TokenInfo } from './token-data'
import { tokenTrust, type TokenTrust, type Listing } from './token-trust'
import { getListings } from './token-verification'
import { getRoute, buildSwap, type QuoteResult, type RouteSummary } from './kyberswap'

/** Keep this much ETH back so a swap can't leave the wallet unable to pay gas. */
export const ETH_GAS_BUFFER = parseUnits('0.00003', 18)

export type ResolvedToken = TokenMeta & { info?: TokenInfo | null }

function makeClient() {
  const url = process.env.BASE_RPC_URL || process.env.BASE_RPC_URL_2 || 'https://mainnet.base.org'
  return createPublicClient({ chain: base, transport: http(url) })
}

let cachedClient: ReturnType<typeof makeClient> | undefined
function rpc(): ReturnType<typeof makeClient> {
  if (!cachedClient) cachedClient = makeClient()
  return cachedClient
}

/**
 * Resolve a token reference for trading. Curated registry wins; otherwise fall
 * back to live search so ANY Base token is tradeable.
 */
export async function resolveTradeToken(input: string): Promise<ResolvedToken | null> {
  if (!input?.trim()) return null

  const curated = resolveToken(input)
  if (curated) {
    const info = curated.isNative ? null : await getTokenInfo(curated.address).catch(() => null)
    return { ...curated, info }
  }

  if (isAddress(input)) {
    const info = await getTokenInfo(input)
    if (!info) return null
    return { symbol: info.symbol, name: info.name, address: info.address, decimals: info.decimals, info }
  }

  const hits = await searchTokens(input, 5)
  // Prefer an exact symbol match, else the deepest-liquidity result.
  const exact = hits.find((h) => h.symbol.toLowerCase() === input.trim().replace(/^\$/, '').toLowerCase())
  const best = exact ?? hits[0]
  if (!best) return null
  return { symbol: best.symbol, name: best.name, address: best.address, decimals: best.decimals, info: best }
}

export type SwapQuote = {
  sell: { symbol: string; address: string; decimals: number; amount: string; amountRaw: string; usd: number }
  buy: { symbol: string; address: string; decimals: number; amount: string; amountRaw: string; usd: number }
  priceImpactPct: number | null
  gasUsd: number
  gasEstimate: string
  hops: number
  feeBps: number
  feeReceiver: string
  feeAmount: string
  rate: string
  routerAddress: string
  /** Opaque -- must be passed straight back to /api/swap/build. */
  routeSummary: RouteSummary
  warnings: string[]
  requiresConfirmation: boolean
  /** Verified status + tiered warning for each side. */
  sellTrust: TokenTrust
  buyTrust: TokenTrust
}

function collectWarnings(sellTok: ResolvedToken, buyTok: ResolvedToken, quote: QuoteResult): { warnings: string[]; requiresConfirmation: boolean } {
  const warnings: string[] = []
  let requiresConfirmation = false

  for (const t of [sellTok, buyTok]) {
    const info = t.info
    if (!info) continue
    if (info.liquidityUsd !== null && info.liquidityUsd < LOW_LIQUIDITY_USD) {
      warnings.push(`${info.symbol} has only $${Math.round(info.liquidityUsd).toLocaleString()} liquidity.`)
      requiresConfirmation = true
    }
    if (info.riskLevel === 'dangerous' || info.riskLevel === 'unknown') {
      warnings.push(`${info.symbol} is rated ${info.riskLevel} — verify the contract before trading.`)
      requiresConfirmation = true
    }
    if (!info.isCurated) {
      warnings.push(`${info.symbol} is not in the app's curated list. Confirm the address is the token you intend to trade.`)
    }
  }

  if (quote.priceImpactPct !== null && quote.priceImpactPct < -5) {
    warnings.push(`High price impact: you lose about ${Math.abs(quote.priceImpactPct).toFixed(1)}% of value on this trade.`)
    requiresConfirmation = true
  }

  return { warnings, requiresConfirmation }
}

function trustOf(t: ResolvedToken, L: Record<string, Listing>): TokenTrust {
  return tokenTrust({
    address: t.address,
    listing: L[t.address.toLowerCase()],
    symbol: t.symbol,
    riskLevel: t.isNative ? null : t.info?.riskLevel ?? null,
    warnings: t.info?.warnings ?? [],
  })
}

/** Build a real, executable quote for any Base pair. */
export async function quoteSwap(params: {
  sellToken: string
  buyToken: string
  /** Human-readable amount, e.g. "0.01". */
  amount: string
  applyFee?: boolean
}): Promise<{ ok: true; quote: SwapQuote } | { ok: false; error: string }> {
  const sellTok = await resolveTradeToken(params.sellToken)
  if (!sellTok) return { ok: false, error: `Could not find a Base token matching "${params.sellToken}".` }
  const buyTok = await resolveTradeToken(params.buyToken)
  if (!buyTok) return { ok: false, error: `Could not find a Base token matching "${params.buyToken}".` }

  if (sellTok.address.toLowerCase() === buyTok.address.toLowerCase()) {
    return { ok: false, error: 'Sell and buy tokens are the same.' }
  }

  let amountRaw: bigint
  try {
    amountRaw = parseUnits(params.amount, sellTok.decimals)
  } catch {
    return { ok: false, error: `"${params.amount}" is not a valid amount.` }
  }
  if (amountRaw <= 0n) return { ok: false, error: 'Amount must be greater than zero.' }

  try {
    const [quote, listings] = await Promise.all([
      getRoute({
        tokenIn: toRouterAddress(sellTok),
        tokenOut: toRouterAddress(buyTok),
        amountIn: amountRaw.toString(),
        applyFee: params.applyFee ?? true,
      }),
      getListings([sellTok.address, buyTok.address]).catch(() => ({}) as Record<string, Listing>),
    ])

    const sellAmount = formatUnits(quote.amountIn, sellTok.decimals)
    const buyAmount = formatUnits(quote.amountOut, buyTok.decimals)
    const { warnings, requiresConfirmation } = collectWarnings(sellTok, buyTok, quote)

    const rateNum = Number(buyAmount) / Number(sellAmount)
    const feeAmount = formatUnits(
      (amountRaw * BigInt(quote.feeBps)) / 10_000n,
      sellTok.decimals,
    )

    return {
      ok: true,
      quote: {
        sell: {
          symbol: sellTok.symbol, address: sellTok.address, decimals: sellTok.decimals,
          amount: sellAmount, amountRaw: quote.amountIn, usd: quote.amountInUsd,
        },
        buy: {
          symbol: buyTok.symbol, address: buyTok.address, decimals: buyTok.decimals,
          amount: buyAmount, amountRaw: quote.amountOut, usd: quote.amountOutUsd,
        },
        priceImpactPct: quote.priceImpactPct,
        gasUsd: quote.gasUsd,
        gasEstimate: quote.gas,
        hops: quote.hops,
        feeBps: quote.feeBps,
        feeReceiver: quote.feeReceiver,
        feeAmount,
        rate: Number.isFinite(rateNum) ? rateNum.toPrecision(6) : '0',
        routerAddress: quote.routerAddress,
        routeSummary: quote.routeSummary,
        warnings,
        requiresConfirmation,
        sellTrust: trustOf(sellTok, listings),
        buyTrust: trustOf(buyTok, listings),
      },
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to fetch a swap route.' }
  }
}

/** On-chain balance of a token (native or ERC-20) for an address. */
export async function getBalance(token: Pick<TokenMeta, 'address' | 'decimals' | 'isNative'>, owner: string): Promise<bigint> {
  const c = rpc()
  if (token.isNative || token.address.toLowerCase() === NATIVE_ETH.toLowerCase()) {
    return c.getBalance({ address: owner as Address })
  }
  return (await c.readContract({
    address: token.address as Address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [owner as Address],
  })) as bigint
}

/** ERC-20 allowance granted to the router. */
export async function getAllowance(tokenAddress: string, owner: string, spender: string): Promise<bigint> {
  return (await rpc().readContract({
    address: tokenAddress as Address,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [owner as Address, spender as Address],
  })) as bigint
}

/**
 * Validate a wallet can actually afford the swap.
 * Checks token balance and, for native ETH sells, that gas money remains.
 */
export async function validateBalance(params: {
  sellToken: Pick<TokenMeta, 'symbol' | 'address' | 'decimals' | 'isNative'>
  amountRaw: string
  wallet: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { sellToken, wallet } = params
  const amount = BigInt(params.amountRaw)

  try {
    const balance = await getBalance(sellToken, wallet)
    const isNative = sellToken.isNative || sellToken.address.toLowerCase() === NATIVE_ETH.toLowerCase()

    if (isNative) {
      if (balance < amount + ETH_GAS_BUFFER) {
        const have = formatUnits(balance, 18)
        const need = formatUnits(amount + ETH_GAS_BUFFER, 18)
        return {
          ok: false,
          error:
            balance < amount
              ? `Insufficient ETH. You have ${have} ETH but need ${formatUnits(amount, 18)} ETH.`
              : `That would leave nothing for gas. You have ${have} ETH; this swap needs ~${need} ETH including a gas buffer.`,
        }
      }
      return { ok: true }
    }

    if (balance < amount) {
      return {
        ok: false,
        error: `Insufficient ${sellToken.symbol}. You have ${formatUnits(balance, sellToken.decimals)} but need ${formatUnits(amount, sellToken.decimals)}.`,
      }
    }

    // Selling an ERC-20 still costs gas in ETH.
    const ethBalance = await rpc().getBalance({ address: wallet as Address })
    if (ethBalance < ETH_GAS_BUFFER) {
      return { ok: false, error: 'Not enough ETH to pay gas for this swap. Add a small amount of ETH first.' }
    }
    return { ok: true }
  } catch (err) {
    console.error('[v0] balance validation failed:', err)
    return { ok: false, error: 'Could not verify your on-chain balance. Please try again.' }
  }
}

export type SwapTx = { to: string; data: string; value: string; gas?: string }

/**
 * Turn a quote into the transaction list the CLIENT signs.
 * Returns an approval tx first when the router lacks allowance.
 *
 * NOTE: this only ever returns UNSIGNED calldata. No private key is used.
 */
export async function buildSwapTxs(params: {
  routeSummary: RouteSummary
  wallet: string
  slippageBps?: number
}): Promise<
  | { ok: true; txs: SwapTx[]; built: Awaited<ReturnType<typeof buildSwap>>; needsApproval: boolean }
  | { ok: false; error: string }
> {
  const { routeSummary, wallet, slippageBps = 100 } = params
  try {
    const built = await buildSwap({ routeSummary, sender: wallet, recipient: wallet, slippageBps })

    const txs: SwapTx[] = []
    const tokenIn = String(routeSummary.tokenIn ?? '')
    const isNative = tokenIn.toLowerCase() === NATIVE_ETH.toLowerCase()
    let needsApproval = false

    if (!isNative) {
      const amountIn = BigInt(routeSummary.amountIn)
      const allowance = await getAllowance(tokenIn, wallet, built.routerAddress).catch(() => 0n)
      if (allowance < amountIn) {
        needsApproval = true
        // approve(spender, amount) -- exact amount, not unlimited.
        const selector = '0x095ea7b3'
        const spender = built.routerAddress.replace(/^0x/, '').toLowerCase().padStart(64, '0')
        const value = amountIn.toString(16).padStart(64, '0')
        txs.push({ to: tokenIn, data: `${selector}${spender}${value}`, value: '0' })
      }
    }

    txs.push({ to: built.to, data: built.data, value: built.value, gas: built.gas })
    return { ok: true, txs, built, needsApproval }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to build the swap transaction.' }
  }
}
