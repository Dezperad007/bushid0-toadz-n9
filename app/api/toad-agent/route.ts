import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { sanitizeAgentMessages } from "@/lib/agent-messages"
import { resolveToadAgentModel } from "@/lib/toad-agent-model"
import { lookupFarcasterVerifiedWallets, pinFarcasterWallet, normalizeEthAddress } from "@/lib/farcaster-wallet-pin"
import { GAME_PLAY_RULE_LINES, GAME_PLAY_RULES } from "@/lib/game-play-policy"
import { buildAppGuide } from "@/lib/app-guide"
import {
  consumeStream,
  convertToModelMessages,
  stepCountIs,
  streamText,
  tool,
  UIMessage,
} from 'ai'
import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { resolveWalletFid } from '@/lib/resolve-wallet-fid'
import { track } from '@/lib/activity-tracker'
import { internalOrigin } from '@/lib/internal-url'
import { callRouteInProcess } from '@/lib/internal-route-call'
import { internalAuthHeaders } from '@/lib/internal-auth'
import { tokenTrust, listingSummary, type TokenTrust, type Listing } from '@/lib/token-trust'
import { getListings, getListing } from '@/lib/token-verification'
import { quoteSwap as quoteSwapService, resolveTradeToken, validateBalance } from '@/lib/swap-service'
import { getTokenInfo, searchTokens, getTrendingTokens as fetchTrending } from '@/lib/token-data'
import { parseUnits, BASE_TOKENS } from '@/lib/base-tokens'
import { pickDailyMessage, pickDailyRiddle, findRiddle } from '@/lib/toby-lore'
import { buildAgentPrompt } from '@/lib/agent-prompt'
import { canonPromptBlock, EMOJI_RULES, searchCanon, canonForModel, citationFor, tokenLoreRole, riddleHint, explainSwapCard } from '@/lib/lore-canon'
import { getTokenSecurity } from '@/lib/token-security'
import { rateLimit, sharedRateLimit, clientIp, type RateLimitResult } from '@/lib/rate-limit'
import { agentSlippageBps } from '@/lib/swap-limits'
import { getVerifiedIdentity } from '@/lib/verified-identity'
import { searchLorePosts } from '@/lib/lore-x'
import { getVaultOwnerKey } from '@/lib/vault-identity'
import { isSealedNft, fetchTobyworldNfts } from '@/lib/tobyworld-nfts'
import { attachRarity } from "@/lib/nft-rarity"
import { listVaultWalletsUnion } from '@/lib/vault-wallets'
import { serviceRoleKey } from "@/lib/supabase-service-key"
import { canonicalPointsFid } from '@/lib/canonical-points-fid'
import {
  CYCLE_SCORE_WEIGHTS,
  cycleTitleFromStored,
  formatPotDisplay,
  liveCycleState,
  timeRemaining,
} from '@/lib/tournament-cycles'
import { loadCycleStandings, resolveCurrentCycle } from '@/lib/tournament-cycle-store'

/** Connected wallet + the visitor's saved vault wallets (same list the vault page uses), deduped. */
async function resolveUserWallets(req: Request, connected: string): Promise<{ address: string; label: string }[]> {
  const out = [{ address: connected.toLowerCase(), label: 'Connected' }]
  try {
    const rows = await listVaultWalletsUnion(req)
    for (const w of rows) {
      const a = String(w.address || '').toLowerCase()
      if (/^0x[0-9a-f]{40}$/.test(a) && !out.some((o) => o.address === a)) out.push({ address: a, label: w.label || 'Saved wallet' })
    }
  } catch (e) {
    console.warn('[v0] toad-agent saved wallets lookup failed:', e instanceof Error ? e.message : e)
  }
  return out
}

export const maxDuration = 60

/**
 * Unified token registry for the agent.
 * - `coingeckoId` is used for CoinGecko `simple/price` lookups (majors).
 * - `address` is used for the DexScreener fallback (Base token contract).
 * - `isEcosystem` tokens (TOBY/TABOSHI/PATIENCE) are priced via our internal
 *   /api/coinbase-market-data endpoint, which already aggregates DexScreener +
 *   CoinGecko with sane fallbacks (and avoids the contract-address ambiguity
 *   between our swap routes and market-data routes).
 */
type AgentToken = { coingeckoId?: string; address?: string; decimals: number; name: string; isEcosystem?: boolean }

/** The three ecosystem elements priced via the internal market-data endpoint. */
const AGENT_ECOSYSTEM = new Set(['TOBY', 'TABOSHI', 'PATIENCE'])
/**
 * Curated Base tokens the agent's price tools leave out. BUSHID0TOADZ7 stays out of
 * the price/ecosystem tools until the owner decides; the agent still knows about it
 * from the system prompt and can look it up with searchToken / checkTokenSafety.
 */
const AGENT_PRICE_EXCLUDED = new Set(['BUSHID0TOADZ7'])

/** Majors that are not Base tokens: price lookups only (CoinGecko), never tradeable here. */
const OFF_BASE_MAJORS: Record<string, AgentToken> = {
  USDT: { coingeckoId: 'tether', decimals: 6, name: 'Tether' },
  BTC: { coingeckoId: 'bitcoin', decimals: 8, name: 'Bitcoin' },
  WBTC: { coingeckoId: 'wrapped-bitcoin', decimals: 8, name: 'Wrapped Bitcoin' },
  SOL: { coingeckoId: 'solana', decimals: 9, name: 'Solana' },
  LINK: { coingeckoId: 'chainlink', decimals: 18, name: 'Chainlink' },
  UNI: { coingeckoId: 'uniswap', decimals: 18, name: 'Uniswap' },
  AAVE: { coingeckoId: 'aave', decimals: 18, name: 'Aave' },
  ARB: { coingeckoId: 'arbitrum', decimals: 18, name: 'Arbitrum' },
  OP: { coingeckoId: 'optimism', decimals: 18, name: 'Optimism' },
}

/**
 * Unified token registry for the agent's price tools, built from lib/base-tokens.ts
 * (the single source of truth for Base addresses + decimals) plus off-Base majors.
 * - `coingeckoId` → CoinGecko `simple/price` (majors).
 * - `address` → DexScreener fallback (Base contract).
 * - `isEcosystem` (TOBY/TABOSHI/PATIENCE) → internal /api/coinbase-market-data.
 */
const TOKENS: Record<string, AgentToken> = {
  ...Object.fromEntries(
    Object.values(BASE_TOKENS)
      .filter((t) => !AGENT_PRICE_EXCLUDED.has(t.symbol.toUpperCase()))
      .map((t) => [
        t.symbol.toUpperCase(),
        {
          coingeckoId: t.coingeckoId,
          address: t.isNative ? undefined : t.address,
          decimals: t.decimals,
          name: t.name,
          isEcosystem: AGENT_ECOSYSTEM.has(t.symbol.toUpperCase()) || undefined,
        } satisfies AgentToken,
      ]),
  ),
  ...OFF_BASE_MAJORS,
}

const supabaseUrl = process.env.SUPABASE_URL!
const supabaseKey = serviceRoleKey()
const supabase = createClient(supabaseUrl, supabaseKey)

// ---------------------------------------------------------------------------
// Price helpers: in-memory cache + multi-source fallback to survive CoinGecko
// 429 rate limits (the free tier throttles aggressively under load).
// ---------------------------------------------------------------------------
type PriceResult = { symbol: string; price: number; change24h: number; marketCap?: number; holders?: number; source: string }
const priceCache = new Map<string, { data: PriceResult; ts: number }>()
const PRICE_TTL = 60_000 // 60s
let ecosystemCache: { data: any; ts: number } | null = null
const ECOSYSTEM_TTL = 60_000

async function fetchEcosystemMarketData(internalBaseUrl: string): Promise<any | null> {
  if (ecosystemCache && Date.now() - ecosystemCache.ts < ECOSYSTEM_TTL) {
    return ecosystemCache.data
  }
  try {
    const res = await callRouteInProcess(() => import('@/app/api/coinbase-market-data/route'), `${internalBaseUrl}/api/coinbase-market-data`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    if (!res.ok) return ecosystemCache?.data ?? null
    const data = await res.json()
    ecosystemCache = { data, ts: Date.now() }
    return data
  } catch {
    return ecosystemCache?.data ?? null
  }
}

async function getPrice(symbolRaw: string, internalBaseUrl: string): Promise<PriceResult | { error: string }> {
  const symbol = symbolRaw.toUpperCase().replace(/^\$/, '')
  const token = TOKENS[symbol]
  if (!token) {
    return { error: `Unknown token "${symbolRaw}". Known tokens: ${Object.keys(TOKENS).join(', ')}.` }
  }

  const cached = priceCache.get(symbol)
  if (cached && Date.now() - cached.ts < PRICE_TTL) return cached.data

  const cacheAndReturn = (r: PriceResult) => {
    priceCache.set(symbol, { data: r, ts: Date.now() })
    return r
  }

  // 1) Ecosystem tokens -> internal market-data endpoint (DexScreener-backed)
  if (token.isEcosystem) {
    const md = await fetchEcosystemMarketData(internalBaseUrl)
    const key = symbol === 'TOBY' ? 'tobyData' : symbol === 'TABOSHI' ? 'taboshiData' : 'patienceData'
    const d = md?.[key]
    if (d?.price) {
      return cacheAndReturn({
        symbol,
        price: d.price,
        change24h: d.priceChange24h ?? 0,
        marketCap: d.marketCap,
        ...(typeof d.holders === 'number' ? { holders: d.holders } : {}),
        source: md.source || 'ecosystem',
      })
    }
  }

  // 2) CoinGecko for majors
  if (token.coingeckoId) {
    try {
      const r = await fetch(
        `https://api.coingecko.com/api/v3/simple/price?ids=${token.coingeckoId}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`,
        { headers: { 'User-Agent': 'BushidoToadz/1.0' } },
      )
      if (r.ok) {
        const data = await r.json()
        const d = data[token.coingeckoId]
        if (d?.usd) {
          return cacheAndReturn({
            symbol,
            price: d.usd,
            change24h: d.usd_24h_change ?? 0,
            marketCap: d.usd_market_cap,
            source: 'coingecko',
          })
        }
      }
    } catch {
      /* fall through to DexScreener */
    }
  }

  // 3) DexScreener fallback by Base contract address
  if (token.address) {
    try {
      const r = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${token.address}`, {
        headers: { 'User-Agent': 'BushidoToadz/1.0' },
      })
      if (r.ok) {
        const j = await r.json()
        const pair = j.pairs?.[0]
        if (pair?.priceUsd) {
          return cacheAndReturn({
            symbol,
            price: Number.parseFloat(pair.priceUsd),
            change24h: pair.priceChange?.h24 ?? 0,
            marketCap: pair.marketCap,
            source: 'dexscreener',
          })
        }
      }
    } catch {
      /* fall through to error */
    }
  }

  // No hard-coded $1 for stablecoins: if every source failed, say the price is
  // unavailable rather than report a peg we could not observe (depegs happen).
  return { error: `Price for ${symbol} is temporarily unavailable. The swamp is misty — try again shortly.` }
}

// ---------------------------------------------------------------------------
// Base on-chain helpers (Alchemy primary, public RPC fallback). These power the
// new agent capabilities: transaction history, gas/network status, and token
// search. All are READ-ONLY — the toad never signs or broadcasts.
// ---------------------------------------------------------------------------
const ALCHEMY_KEY = process.env.ALCHEMY_API_KEY
const alchemyUrl = () =>
  ALCHEMY_KEY && ALCHEMY_KEY !== 'demo' && ALCHEMY_KEY.length > 10
    ? `https://base-mainnet.g.alchemy.com/v2/${ALCHEMY_KEY}`
    : null
const PUBLIC_BASE_RPCS = ['https://base.drpc.org', 'https://1rpc.io/base', 'https://mainnet.base.org']

// JSON-RPC call: try Alchemy first, then public RPCs.
async function baseRpc(method: string, params: any[]): Promise<any> {
  const endpoints = [alchemyUrl(), ...PUBLIC_BASE_RPCS].filter(Boolean) as string[]
  for (const url of endpoints) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      })
      if (r.ok) {
        const j = await r.json()
        if (!j.error && j.result !== undefined) return j.result
      }
    } catch {
      /* try next endpoint */
    }
  }
  return null
}

// Recent transfers (sends + receives) for an address on Base via Alchemy.
async function getAssetTransfers(address: string, limit = 8): Promise<any> {
  const url = alchemyUrl()
  if (!url) return { error: 'Transaction history requires the Alchemy indexer, which is not configured.' }
  const categories = ['external', 'erc20', 'erc721', 'erc1155']
  const common = {
    fromBlock: '0x0',
    toBlock: 'latest',
    category: categories,
    withMetadata: true,
    excludeZeroValue: true,
    maxCount: '0x14', // 20
    order: 'desc',
  }
  try {
    const [sent, received] = await Promise.all([
      baseRpc('alchemy_getAssetTransfers', [{ ...common, fromAddress: address }]),
      baseRpc('alchemy_getAssetTransfers', [{ ...common, toAddress: address }]),
    ])
    const merge = [...(sent?.transfers || []), ...(received?.transfers || [])]
    if (merge.length === 0) return { transfers: [] }
    // Sort by block number desc, de-dup by hash+direction, trim to limit.
    const seen = new Set<string>()
    const norm = merge
      .sort((a, b) => Number.parseInt(b.blockNum, 16) - Number.parseInt(a.blockNum, 16))
      .map((t) => {
        const direction = t.from?.toLowerCase() === address.toLowerCase() ? 'sent' : 'received'
        return {
          direction,
          asset: t.asset || (t.category === 'external' ? 'ETH' : 'token'),
          value: t.value != null ? Number(t.value) : null,
          counterparty: direction === 'sent' ? t.to : t.from,
          hash: t.hash,
          timestamp: t.metadata?.blockTimestamp || null,
          category: t.category,
        }
      })
      .filter((t) => {
        const key = `${t.hash}-${t.direction}-${t.asset}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, limit)
    return { transfers: norm }
  } catch (e) {
    return { error: 'Could not read the transaction scrolls right now.' }
  }
}

// Current Base gas price (gwei) + a rough cost estimate for a swap.
async function getGasStatus(): Promise<any> {
  const hex = await baseRpc('eth_gasPrice', [])
  if (!hex) return { error: 'Gas oracle is misty right now — try again shortly.' }
  const wei = Number.parseInt(hex, 16)
  const gwei = wei / 1e9
  // Typical swap ~150k gas; ETH price for USD estimate.
  const swapGas = 150_000
  const ethCost = (wei * swapGas) / 1e18
  let usdCost: number | null = null
  try {
    const eth = await getPrice('ETH', '')
    if (!('error' in eth)) usdCost = ethCost * eth.price
  } catch {
    /* ignore */
  }
  const level = gwei < 0.05 ? 'very low' : gwei < 0.2 ? 'low' : gwei < 1 ? 'moderate' : 'elevated'
  return {
    gasPriceGwei: Number(gwei.toFixed(4)),
    networkCondition: level,
    estimatedSwapCostEth: Number(ethCost.toFixed(8)),
    estimatedSwapCostUsd: usdCost != null ? Number(usdCost.toFixed(4)) : null,
  }
}

// Resolve a token symbol/name to a Base contract via DexScreener search.
async function searchTokenOnBase(query: string): Promise<any> {
  const q = query.trim().replace(/^\$/, '')
  // Prefer our curated registry first (authoritative for ecosystem + majors).
  const known = TOKENS[q.toUpperCase()]
  try {
    const r = await fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`, {
      headers: { 'User-Agent': 'BushidoToadz/1.0' },
    })
    if (!r.ok) return known ? { results: [knownToResult(q.toUpperCase(), known)] } : { results: [] }
    const j = await r.json()
    const basePairs = (j.pairs || []).filter((p: any) => p.chainId === 'base')
    const results = basePairs.slice(0, 5).map((p: any) => ({
      symbol: p.baseToken?.symbol,
      name: p.baseToken?.name,
      address: p.baseToken?.address,
      priceUsd: p.priceUsd ? Number.parseFloat(p.priceUsd) : null,
      liquidityUsd: p.liquidity?.usd ?? null,
      volume24hUsd: p.volume?.h24 ?? null,
      dex: p.dexId,
    }))
    if (results.length === 0 && known) return { results: [knownToResult(q.toUpperCase(), known)] }
    return { results }
  } catch {
    return known ? { results: [knownToResult(q.toUpperCase(), known)] } : { error: 'Token search is unavailable right now.' }
  }
}
function knownToResult(symbol: string, t: { address?: string; decimals: number; name: string }) {
  return { symbol, name: t.name, address: t.address || null, priceUsd: null, liquidityUsd: null, volume24hUsd: null, dex: 'registry' }
}

// Built from the lore canon (lib/lore-canon.ts); see lib/agent-prompt.ts.
const TOAD_AGENT_SYSTEM_PROMPT = buildAgentPrompt(canonPromptBlock(), EMOJI_RULES, buildAppGuide(GAME_PLAY_RULE_LINES))

// ---------------------------------------------------------------------------
// Swap / token helpers shared by the trading tools.
// ---------------------------------------------------------------------------

/**
 * Normalize a user-supplied amount into token units.
 * Accepts "0.01" (token units) or "$50" (USD, converted at the live price).
 */
async function resolveAmountToTokenUnits(
  tokenRef: string,
  amount: string,
  internalBaseUrl: string,
): Promise<{ amount: string } | { error: string }> {
  const raw = amount.trim()
  const isUsd = raw.startsWith('$')
  const num = Number.parseFloat(raw.replace(/^\$/, '').replace(/,/g, ''))
  if (!Number.isFinite(num) || num <= 0) return { error: `"${amount}" is not a valid amount.` }

  if (!isUsd) return { amount: String(num) }

  // USD -> token units. Prefer the curated price path, fall back to market data.
  const symbol = tokenRef.trim().replace(/^\$/, '').toUpperCase()
  const priceRes = await getPrice(symbol, internalBaseUrl)
  if (!('error' in priceRes) && priceRes.price > 0) {
    return { amount: String(num / priceRes.price) }
  }

  const resolved = await resolveTradeToken(tokenRef)
  const live = resolved?.info?.priceUsd
  if (live && live > 0) return { amount: String(num / live) }

  return { error: `Cannot convert ${amount} — no live USD price available for ${tokenRef}.` }
}

/** Shape a quote for the model: compact, explicit, no giant routeSummary. */
function formatQuoteForModel(q: {
  sell: { symbol: string; amount: string; usd: number }
  buy: { symbol: string; amount: string; usd: number }
  priceImpactPct: number | null
  priceImpactSource?: 'router' | 'spot' | null
  gasUsd: number
  rate: string
  hops: number
  feeBps: number
  feeAmount: string
  warnings: string[]
  sellTrust?: TokenTrust
  buyTrust?: TokenTrust
  impactLevel?: string
  buySecurity?: any
}) {
  return {
    plainWords: explainSwapCard(q as any),
    sell: `${q.sell.amount} ${q.sell.symbol}`,
    sellUSD: q.sell.usd > 0 ? `$${q.sell.usd.toFixed(2)}` : null,
    receive: `${q.buy.amount} ${q.buy.symbol}`,
    receiveUSD: q.buy.usd > 0 ? `$${q.buy.usd.toFixed(2)}` : null,
    rate: `1 ${q.sell.symbol} = ${q.rate} ${q.buy.symbol}`,
    priceImpact: q.priceImpactPct !== null ? `${q.priceImpactPct.toFixed(2)}%${q.priceImpactSource === 'spot' ? ' (measured against spot price)' : ''}` : 'unknown',
    estimatedGas: `$${q.gasUsd.toFixed(4)}`,
    routeHops: q.hops,
    platformFee: q.feeBps > 0 ? `${q.feeBps / 100}% (${q.feeAmount} ${q.sell.symbol})` : 'none',
    warnings: q.warnings,
    sellVerification: q.sellTrust ? `${q.sellTrust.level} (${listingSummary(q.sellTrust.listing)})` : null,
    buyVerification: q.buyTrust ? `${q.buyTrust.level} (${listingSummary(q.buyTrust.listing)})` : null,
    sellTrust: q.sellTrust,
    buyTrust: q.buyTrust,
    trustNote: 'State the verification level for BOTH tokens and name the sources (Coinbase, CMC, CoinGecko, DexScreener) plus any caution/danger reasons in your reply.',
  }
}

/** Shape token market data for the model. */
function formatTokenForModel(t: {
  symbol: string
  name: string
  address: string
  priceUsd: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
  fdvUsd: number | null
  priceChange24h: number | null
  pairCount: number
  dexId?: string
  isCurated: boolean
  isEcosystem: boolean
  riskLevel: string
  warnings: string[]
}, listings: Record<string, Listing> = {}) {
  const listing = listings[t.address.toLowerCase()]
  return {
    symbol: t.symbol,
    name: t.name,
    address: t.address,
    priceUSD: t.priceUsd,
    change24h: t.priceChange24h !== null ? `${t.priceChange24h.toFixed(2)}%` : null,
    liquidityUSD: t.liquidityUsd,
    volume24hUSD: t.volume24hUsd,
    fdvUSD: t.fdvUsd,
    pairCount: t.pairCount,
    topDex: t.dexId ?? null,
    inAppCuratedList: t.isCurated,
    ecosystemToken: t.isEcosystem,
    riskLevel: t.riskLevel,
    warnings: t.warnings,
    verification: listing ? `${tokenTrust({ address: t.address, listing }).level} (${listingSummary(listing)})` : 'not checked',
    trust: tokenTrust({ address: t.address, symbol: t.symbol, listing, riskLevel: t.riskLevel, warnings: t.warnings }),
  }
}

/** Decode a Base transaction into a plain-language summary. */
async function explainTx(txHash: string): Promise<any> {
  if (!/^0x[a-fA-F0-9]{64}$/.test(txHash.trim())) {
    return { error: 'That is not a valid transaction hash (expected 0x followed by 64 hex characters).' }
  }
  const hash = txHash.trim()

  const [tx, receipt] = await Promise.all([
    baseRpc('eth_getTransactionByHash', [hash]),
    baseRpc('eth_getTransactionReceipt', [hash]),
  ])

  if (!tx) {
    return { error: 'Transaction not found on Base. It may be pending, dropped, or on another chain.' }
  }

  const status = receipt ? (receipt.status === '0x1' ? 'success' : 'failed') : 'pending'
  const valueWei = BigInt(tx.value ?? '0x0')
  const gasUsed = receipt?.gasUsed ? BigInt(receipt.gasUsed) : null
  const gasPrice = tx.gasPrice ? BigInt(tx.gasPrice) : null
  const feeWei = gasUsed && gasPrice ? gasUsed * gasPrice : null

  let timestamp: number | null = null
  if (receipt?.blockNumber) {
    const block = await baseRpc('eth_getBlockByNumber', [receipt.blockNumber, false])
    if (block?.timestamp) timestamp = Number(BigInt(block.timestamp)) * 1000
  }

  const transferCount = (receipt?.logs ?? []).filter(
    (l: any) => l.topics?.[0] === '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
  ).length

  return {
    hash,
    status,
    from: tx.from,
    to: tx.to,
    ethValue: `${Number(valueWei) / 1e18} ETH`,
    gasFeeETH: feeWei !== null ? `${Number(feeWei) / 1e18} ETH` : null,
    blockNumber: receipt?.blockNumber ? Number(BigInt(receipt.blockNumber)) : null,
    tokenTransfersInTx: transferCount,
    ageMinutes: timestamp ? Math.round((Date.now() - timestamp) / 60000) : null,
    explorer: `https://basescan.org/tx/${hash}`,
    interpretation:
      status === 'failed'
        ? 'This transaction reverted — it consumed gas but produced no state change.'
        : transferCount > 1
          ? `Likely a swap or multi-token operation (${transferCount} token transfers in one transaction).`
          : transferCount === 1
            ? 'A single token transfer.'
            : valueWei > 0n
              ? 'A plain ETH transfer.'
              : 'A contract interaction with no token movement.',
  }
}


// Matches a leading greeting sentence/line: "*ribbit* Greetings, pond dweller. The mist parts..." etc.
const GREETING_RE =
  /^\s*(?:(?:\*(?:ribbit|croak)\*\s*)|(?:(?:greetings|gm|hello|ah)[^.!?\n]*(?:pond dweller|toadgang|tadpole)[^.!?\n]*[.!?\u2014-]*\s*)|(?:(?:the mist parts|we move not by leaps)[^.!?\n]*[.!?"\u201d]*\s*(?:we move by stillness[.!?"\u201d]*)?\s*)|(?:[\u2014-]\s*)|(?:this humble (?:toad|amphibian)[^.!?\n]*(?:reads|hears|answers)[^.!?\n]*[.!?]\s*))+/i

async function todaysGamePoints(fid: number): Promise<{ todaysGamePoints: number; dailyGameCap: number }> {
  const d = new Date()
  const dayStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString()
  try {
    const { data } = await supabase
      .from('user_activities')
      .select('points_earned')
      .eq('fid', fid)
      .eq('activity_type', 'game_score')
      .gte('created_at', dayStart)
    const todays = (data || []).reduce((sum, row) => sum + (Number(row.points_earned) || 0), 0)
    return { todaysGamePoints: todays, dailyGameCap: GAME_PLAY_RULES.dailyPointsCap }
  } catch {
    return { todaysGamePoints: 0, dailyGameCap: GAME_PLAY_RULES.dailyPointsCap }
  }
}

function stripLeadingGreeting() {
  return new TransformStream<any, any>({
    start() {
      ;(this as any).buf = ''
      ;(this as any).done = false
      ;(this as any).id = null
    },
    transform(chunk, controller) {
      const st = this as any
      if (st.done || chunk.type !== 'text-delta') {
        if (!st.done && chunk.type === 'text-end' && st.buf) {
          controller.enqueue({ type: 'text-delta', id: st.id, text: st.buf.replace(GREETING_RE, '') || st.buf })
          st.buf = ''
          st.done = true
        }
        controller.enqueue(chunk)
        return
      }
      st.id = chunk.id
      st.buf += chunk.text
      if (st.buf.length < 220 && !/\n\n/.test(st.buf)) return
      const stripped = st.buf.replace(GREETING_RE, '')
      controller.enqueue({ ...chunk, text: stripped.length ? stripped : st.buf })
      st.buf = ''
      st.done = true
    },
    flush(controller) {
      const st = this as any
      if (!st.done && st.buf) controller.enqueue({ type: 'text-delta', id: st.id, text: st.buf.replace(GREETING_RE, '') || st.buf })
    },
  })
}


/** Format a cycle boundary in Eastern time, the zone the Cycle announcements use. */
function formatCycleTimeEt(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(d) + ' ET'
  )
}

/**
 * Current Tournament Cycle board for the agent: cycle facts plus the top rows and
 * the signed-in user's own Cycle rank. Read-only; uses the same standings the
 * /leaderboard Cycle tab shows. FID is the canonical points fid, or null.
 */
async function cycleBoardForAgent(limit: number, fid: number | null): Promise<Record<string, unknown>> {
  try {
    const now = Date.now()
    const { cycle } = await resolveCurrentCycle(now)
    const state = liveCycleState(cycle, now)
    const remaining = timeRemaining(cycle, now)
    let standings: Awaited<ReturnType<typeof loadCycleStandings>> = []
    if (state !== 'upcoming') {
      try {
        standings = await loadCycleStandings(cycle)
      } catch (e) {
        console.warn('[v0] toad-agent cycle standings failed:', e instanceof Error ? e.message : e)
        return { error: 'The Cycle board scroll is smudged. Try again shortly.' }
      }
    }
    const row = (u: (typeof standings)[number]) => ({
      rank: u.rank,
      name: u.displayName || u.username || 'Anonymous Toad',
      cyclePoints: u.cyclePoints,
      gamesPlayed: u.gamesPlayed,
      drips: u.dripCount,
    })
    const mine = fid != null ? standings.find((u) => Number(u.fid) === Number(fid)) ?? null : null
    return {
      board: 'Cycle',
      cycle: cycleTitleFromStored(cycle.cycleNumber, cycle.title),
      state,
      startsAt: formatCycleTimeEt(cycle.startsAt),
      endsAt: formatCycleTimeEt(cycle.endsAt),
      timeRemaining: remaining.display,
      toadHoard: formatPotDisplay(cycle),
      payoutSplit: (cycle.payoutSplit ?? [50, 30, 20]).join(' / ') + ' to the top 3',
      weights: 'Super Toby game points x' + CYCLE_SCORE_WEIGHTS.game + ', shares x' + CYCLE_SCORE_WEIGHTS.share + ', daily reveals x' + CYCLE_SCORE_WEIGHTS.reveal + ', other positive activity x' + CYCLE_SCORE_WEIGHTS.default,
      totalUsers: standings.length,
      top: standings.slice(0, limit).map(row),
      me: mine
        ? row(mine)
        : state === 'upcoming'
          ? { note: 'The cycle has not started yet.' }
          : { rank: null, cyclePoints: 0, note: 'No Cycle points yet this cycle.' },
      note: 'cyclePoints are weighted Cycle points. Ranks here are the Cycle board, not the All-Time leaderboard.',
    }
  } catch (e) {
    console.warn('[v0] toad-agent cycle board failed:', e instanceof Error ? e.message : e)
    return { error: 'The Cycle board scroll is smudged. Try again shortly.' }
  }
}

export async function POST(req: NextRequest) {
  try {
    const __jb569 = await parseJsonBody(req)
    if (!__jb569.ok) return badJsonResponse(__jb569)
    const body = __jb569.data
    const { messages: rawMessages, walletAddress: bodyWalletAddress }: { messages: UIMessage[]; walletAddress?: string } = body
    const messages = sanitizeAgentMessages(rawMessages)


    // Signed-in visitors only (Farcaster Quick Auth JWT or SIWE wallet session):
    // the model costs money per message, so anonymous callers are turned away.
    const identity = await getVerifiedIdentity(req)
    if (!identity) {
      return NextResponse.json(
        { error: 'sign_in_required', message: 'The toad only speaks with known travellers. Sign in to chat.' },
        { status: 401 },
      )
    }

    // Wallet-session users chat as their signed wallet. Farcaster users are pinned to
    // wallets verified for that FID (Neynar / primary-address / profile). See
    // lib/farcaster-wallet-pin.ts for the documented fallback when lookup is not configured.
    let walletAddress: string | null = identity.kind === 'wallet' ? identity.wallet : null
    if (identity.kind === 'farcaster') {
      const requested = bodyWalletAddress || req.headers.get('x-wallet-address')
      const lookup = await lookupFarcasterVerifiedWallets(identity.fid)
      let profileWallets: string[] = []
      try {
        const { data: profile } = await supabase
          .from('user_profiles')
          .select('wallet_address, custody_address')
          .eq('fid', identity.fid)
          .maybeSingle()
        profileWallets = [profile?.wallet_address, profile?.custody_address].filter(Boolean) as string[]
      } catch (e) {
        console.warn('[v0] toad-agent profile wallet lookup failed:', e instanceof Error ? e.message : e)
      }
      const pinned = pinFarcasterWallet({
        requested,
        verified: lookup.addresses,
        profileWallets,
        lookupConfigured: lookup.lookupConfigured,
      })
      if (!pinned.ok) {
        return NextResponse.json({ error: pinned.error }, { status: pinned.status })
      }
      if (pinned.fallback) {
        console.warn(
          '[v0] toad-agent Farcaster wallet lookup is not configured (NEYNAR_API_KEY missing and primary-address lookup failed); accepting the client wallet without pinning.',
        )
      }
      walletAddress = pinned.wallet
    }

    if (!walletAddress) {
      return NextResponse.json({ error: 'Wallet address required' }, { status: 400 })
    }
    // "Me" for the leaderboard, as a trusted in-process call: the verified Farcaster fid,
    // or the signed wallet for wallet-session users (never an unverified body wallet alone).
    const leaderboardMeQuery =
      identity.kind === 'farcaster'
        ? `currentFid=${identity.fid}`
        : `currentWallet=${encodeURIComponent(identity.wallet.toLowerCase())}`
    if (!normalizeEthAddress(walletAddress)) {
      return NextResponse.json({ error: 'Invalid wallet address' }, { status: 400 })
    }
    if (messages.length === 0) {
      return NextResponse.json({ error: 'No message to answer' }, { status: 400 })
    }

    // Limits: 20 messages/hour per signed-in user and 60/hour per IP (shared across
    // instances via Supabase, falling back to in-memory), plus a short burst guard.
    const HOUR = 3_600_000
    const ip = clientIp(req.headers)
    const userKey = `toad-agent:u:${identity.fid}`
    const ipKey = `toad-agent:ip:${ip}`
    const [hourUser, hourIp] = await Promise.all([
      sharedRateLimit(userKey, 20, HOUR),
      sharedRateLimit(ipKey, 60, HOUR),
    ])
    const checks: RateLimitResult[] = [
      hourUser ?? rateLimit(userKey, 20, HOUR),
      hourIp ?? rateLimit(ipKey, 60, HOUR),
      rateLimit(`toad-agent:burst:${identity.fid}`, 6, 60_000),
    ]
    const blocked = checks.filter((c) => !c.ok)
    if (blocked.length) {
      const retryAfter = Math.max(1, Math.ceil((Math.max(...blocked.map((c) => c.resetAt)) - Date.now()) / 1000))
      return NextResponse.json(
        { error: 'rate_limited', message: 'The toad needs a breath. Try again a little later.', retryAfter },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } },
      )
    }
    // sanitizeAgentMessages already keeps only recent user/assistant text turns.

    // toad agent∅07 is free for every connected wallet.
    const actorFid: number | null = identity.kind === 'farcaster' ? identity.fid : null
    // Canonical points fid (linked wallet/Farcaster profiles folded onto the primary),
    // the same id the Cycle board ranks by.
    let cycleFid: number | null = null
    try {
      cycleFid = await canonicalPointsFid(identity)
    } catch {
      cycleFid = actorFid
    }
    void track.agentMessage(actorFid, walletAddress, { messageCount: messages?.length ?? 0 })

  // Get base URL for internal API calls - use the request's origin, corrected
  // for proxied localhost (https -> http) so self-fetches don't fail with
  // ERR_SSL_PACKET_LENGTH_TOO_LONG in the preview environment.
  const internalBaseUrl = internalOrigin(req.url)
    const userWallets = await resolveUserWallets(req, walletAddress)
    const isFirstTurn = !messages.some((m) => m.role === 'assistant')

    // Inject the user's wallet address into the system prompt
    const dynamicSystemPrompt =
      TOAD_AGENT_SYSTEM_PROMPT +
      `

USER'S WALLET ADDRESS: ${walletAddress}
This is the connected user's wallet. For getWalletBalances and getMyStats, use this address automatically — do not ask the user for it.
THE USER'S WALLETS (connected + saved in their vault): ${userWallets.length}. getWalletBalances and getMyNfts already cover all of them combined.

CONVERSATION TURN: ${isFirstTurn ? 'FIRST reply. You may open with ONE short mystical greeting.' : 'FOLLOW-UP reply. Do NOT greet ("Greetings", "pond dweller", "the mist parts", *ribbit* openers) and do NOT open with the stillness quote. Start directly with the answer.'}`

    const result = streamText({
      model: resolveToadAgentModel(),
      system: dynamicSystemPrompt,
      messages: await convertToModelMessages(messages as UIMessage[]),
      abortSignal: req.signal,
      // Safety net: on follow-up turns, strip a leading greeting the model adds anyway.
      experimental_transform: isFirstTurn ? undefined : stripLeadingGreeting,
      tools: {
        // Live price for a single token (cached + multi-source fallback)
        getTokenPrice: tool({
          description:
            'Get the current price, 24h change, and market cap for ONE cryptocurrency token. Use when users ask about a token price or "how much is X worth".',
          inputSchema: z.object({
            symbol: z.string().describe('Token symbol, e.g. ETH, BTC, USDC, SOL, TOBY, TABOSHI, PATIENCE'),
          }),
          execute: async ({ symbol }) => {
            return await getPrice(symbol, internalBaseUrl)
          },
        }),

        // Multiple token prices at once
        getMultiplePrices: tool({
          description: 'Get prices for multiple tokens at once. Use when comparing several tokens.',
          inputSchema: z.object({
            symbols: z.array(z.string()).describe('Array of token symbols, e.g. ["ETH", "BTC", "TOBY"]'),
          }),
          execute: async ({ symbols }) => {
            const results = await Promise.all(symbols.map((s) => getPrice(s, internalBaseUrl)))
            const prices: Record<string, { price: number; change24h: number; marketCap?: number }> = {}
            const errors: string[] = []
            results.forEach((r, i) => {
              if ('error' in r) errors.push(`${symbols[i]}: ${r.error}`)
              else prices[r.symbol] = { price: r.price, change24h: r.change24h, marketCap: r.marketCap }
            })
            return { prices, ...(errors.length ? { errors } : {}) }
          },
        }),

        // Bushido Toadz ecosystem market data
        getEcosystemStats: tool({
          description:
            'Get live market data for the Bushido Toadz ecosystem tokens TOBY, TABOSHI, and PATIENCE (price, market cap, 24h change; holder count only when present). Use when asked about "the ecosystem" or these tokens together. If no holders field is returned, do not mention holder counts at all.',
          inputSchema: z.object({}),
          execute: async () => {
            const md = await fetchEcosystemMarketData(internalBaseUrl)
            if (!md) return { error: 'Ecosystem market data is temporarily unavailable.' }
            const fmt = (d: any) =>
              d
                ? {
                    price: d.price,
                    marketCap: d.marketCap,
                    change24h: d.priceChange24h ?? 0,
                    ...(typeof d.holders === 'number' ? { holders: d.holders } : {}),
                  }
                : null
            return {
              toby: fmt(md.tobyData),
              taboshi: fmt(md.taboshiData),
              patience: fmt(md.patienceData),
              ethPrice: md.ethPrice,
              source: md.source,
            }
          },
        }),

        // Wallet token balances (uses connected wallet automatically)
        getWalletBalances: tool({
          description:
            "Get the user's token balances and total USD value on Base across ALL their wallets (connected + vault-saved), with TOBY, PATIENCE and TABOSHI always listed when held. Use for 'my wallet', 'my portfolio', 'what do I hold', 'how much TOBY do I have'. Pass an address only if the user asks about one specific wallet.",
          inputSchema: z.object({
            address: z.string().nullable().describe('One specific wallet. Leave null for all of the user\'s wallets combined.'),
          }),
          execute: async ({ address }) => {
            const targets = address && /^0x[0-9a-fA-F]{40}$/.test(address) ? [address.toLowerCase()] : userWallets.map((w) => w.address)
            try {
              const results = await Promise.all(
                targets.map(async (t) => {
                  try {
                    const r = await callRouteInProcess(() => import('@/app/api/wallet/tokens/route'), `${internalBaseUrl}/api/wallet/tokens?address=${t}`)
                    const d = await r.json()
                    return d.error ? { address: t, error: String(d.error), tokens: [] as any[] } : { address: t, tokens: (d.tokens || []) as any[] }
                  } catch {
                    return { address: t, error: 'unreachable', tokens: [] as any[] }
                  }
                }),
              )
              const core = ['TOBY', 'PATIENCE', 'TABOSHI']
              const summarize = (toks: any[]) => {
                const sorted = [...toks].sort((a, b) => (b.balanceUSD || 0) - (a.balanceUSD || 0))
                const shown = [...sorted.slice(0, 6), ...sorted.slice(6).filter((t) => core.includes(String(t.symbol).toUpperCase()))]
                return {
                  tokens: shown.map((t) => ({ symbol: t.symbol, balance: (Number.parseFloat(t.balance) || 0).toFixed(4), balanceUSD: t.balanceUSD ? `$${Number(t.balanceUSD).toFixed(2)}` : 'N/A' })),
                  totalValueUSD: `$${toks.reduce((s, t) => s + (t.balanceUSD || 0), 0).toFixed(2)}`,
                  // Full inventory counts (the Toad Army tab can sweep the dust).
                  tokenCount: toks.length,
                  dustUnder5USD: toks.filter((t) => !t.isNative && !t.suspicious && t.price != null && (t.balanceUSD || 0) < 5).length,
                  noPriceCount: toks.filter((t) => t.price == null && !t.suspicious).length,
                  flaggedSpamCount: toks.filter((t) => t.suspicious).length,
                }
              }
              const labelFor = (a: string) => {
                const w = userWallets.find((x) => x.address === a)
                return w ? `${w.label} (${a.slice(0, 6)}…${a.slice(-4)})` : a
              }
              const connectedAddr = userWallets[0]?.address
              const byWallet = results.map((r) => ({ wallet: labelFor(r.address), address: r.address, ...(r.error ? { error: r.error } : summarize(r.tokens)) }))
              const connected = byWallet.find((w) => w.address === connectedAddr) ?? null
              const vault = byWallet.filter((w) => w.address !== connectedAddr)
              const agg = new Map<string, { symbol: string; balance: number; usd: number }>()
              for (const r of results)
                for (const t of r.tokens) {
                  const key = String(t.address || t.contractAddress || t.symbol).toLowerCase()
                  const cur = agg.get(key) ?? { symbol: t.symbol, balance: 0, usd: 0 }
                  cur.balance += Number.parseFloat(t.balance) || 0
                  cur.usd += t.balanceUSD || 0
                  agg.set(key, cur)
                }
              const all = [...agg.values()].sort((x, y) => y.usd - x.usd)
              const shown = [...all.slice(0, 10), ...all.slice(10).filter((t) => core.includes(String(t.symbol).toUpperCase()))]
              const totalValue = all.reduce((sum, t) => sum + t.usd, 0)
              const failed = results.filter((r) => r.error).map((r) => r.address)
              return {
                connected,
                vault,
                note: 'Attribute balances by wallet: connected wallet first, then each vault wallet; combined = totals across all.',
                combinedTokens: shown.map((t) => ({
                  symbol: t.symbol,
                  balance: t.balance.toFixed(4),
                  balanceUSD: t.usd ? `$${t.usd.toFixed(2)}` : 'N/A',
                })),
                totalTokens: all.length,
                totalValueUSD: `$${totalValue.toFixed(2)}`,
                walletsChecked: targets.length,
                ...(failed.length ? { walletsFailed: failed } : {}),
              }
            } catch (error) {
              console.error('[v0] getWalletBalances error:', error)
              return { error: 'Failed to fetch wallet balances' }
            }
          },
        }),

        // The user's own Bushido Toadz progress + leaderboard rank
        getMyStats: tool({
          description:
            "Get the user's OWN Bushido Toadz progress: total points, All unclaimed points, Today's game points, daily game cap, claim streak, games played, tokens claimed, high score, All-Time leaderboard rank, and cycleBoard: the user's rank and weighted points on the current Tournament Cycle board. Use for 'my points', 'my rank', 'my streak', 'how am I doing', 'my cycle rank'.",
          inputSchema: z.object({}),
          execute: async () => {
            try {
              // Resolve the user the SAME way the leaderboard does, so "my rank"
              // here matches the leaderboard (linked Farcaster profiles, combined
              // points). Fall back to the wallet-derived fid profile.
              let lbMe: any = null
              try {
                const lbRes = await callRouteInProcess(
                  () => import('@/app/api/leaderboard/route'),
                  `${internalBaseUrl}/api/leaderboard?limit=25&${leaderboardMeQuery}`,
                  { headers: internalAuthHeaders() },
                )
                if (lbRes.ok) {
                  const lb = await lbRes.json()
                  lbMe = Array.isArray(lb.users) ? lb.users.find((u: any) => u.isCurrentUser) ?? null : null
                }
              } catch {}
              const fid = lbMe?.fid && lbMe.fid > 0 ? lbMe.fid : await resolveWalletFid(walletAddress)
              const { data: profile } = await supabase
                .from('user_profiles')
                .select(
                  'fid, display_name, custom_display_name, total_points, available_points, streak_days, games_played, claimed_tokens, high_score',
                )
                .eq('fid', fid)
                .maybeSingle()

              const gameDay = await todaysGamePoints(fid)

              if (!profile && lbMe) {
                return {
                  displayName: lbMe.displayName || lbMe.username || 'Anonymous Toad',
                  totalPoints: lbMe.points ?? 0,
                  availablePoints: lbMe.availablePoints ?? 0,
                  availablePointsLabel: 'All unclaimed points',
                  todaysGamePoints: gameDay.todaysGamePoints,
                  dailyGameCap: gameDay.dailyGameCap,
                  todaysGamePointsLabel: "Today's game points",
                  streakDays: lbMe.streakDays ?? 0,
                  gamesPlayed: lbMe.gamesPlayed ?? 0,
                  claimedTokens: lbMe.claimedTokens ?? 0,
                  highScore: null,
                  leaderboardRank: lbMe.rank ?? null,
                  leaderboardRankBoard: 'All-Time',
                  cycleBoard: await cycleBoardForAgent(0, cycleFid),
                }
              }
              if (!profile) {
                return {
                  error:
                    'No progress found for your wallet yet. Claim daily and play Super Toby to begin earning, pond dweller.',
                  cycleBoard: await cycleBoardForAgent(0, cycleFid),
                }
              }

              // Efficient rank: count profiles with strictly more points, +1
              const { count: ahead } = await supabase
                .from('user_profiles')
                .select('fid', { count: 'exact', head: true })
                .gt('total_points', profile.total_points)

              return {
                displayName: profile.custom_display_name || profile.display_name || 'Anonymous Toad',
                totalPoints: profile.total_points ?? 0,
                availablePoints: profile.available_points ?? 0,
                availablePointsLabel: 'All unclaimed points',
                todaysGamePoints: gameDay.todaysGamePoints,
                dailyGameCap: gameDay.dailyGameCap,
                todaysGamePointsLabel: "Today's game points",
                streakDays: profile.streak_days ?? 0,
                gamesPlayed: profile.games_played ?? 0,
                claimedTokens: profile.claimed_tokens ?? 0,
                highScore: profile.high_score ?? 0,
                // Prefer the leaderboard's numbers (combined/linked points) when available.
                ...(lbMe ? { totalPoints: lbMe.points ?? profile.total_points ?? 0 } : {}),
                leaderboardRank: lbMe?.rank ?? (ahead ?? 0) + 1,
                leaderboardRankBoard: 'All-Time',
                cycleBoard: await cycleBoardForAgent(0, cycleFid),
              }
            } catch (error) {
              console.error('[v0] getMyStats error:', error)
              return { error: 'Could not read your stats from the ancient scrolls right now.' }
            }
          },
        }),

        // REAL executable swap quote for ANY Base token pair (read-only)
        quoteSwap: tool({
          description:
            'Get a REAL executable swap quote for any Base token pair: exact output amount, USD values, price impact, gas cost, and route hops (no platform fee). Works with any token symbol OR raw contract address. Use when the user asks "how much would I get", wants a price check, or is comparing trades. This does NOT execute anything.',
          inputSchema: z.object({
            fromToken: z.string().describe('Token to sell: symbol (ETH, USDC, TOBY) or a 0x contract address.'),
            toToken: z.string().describe('Token to buy: symbol or a 0x contract address.'),
            amount: z
              .string()
              .describe('Amount to sell in token units (e.g. "0.01") or USD if prefixed with $ (e.g. "$50").'),
          }),
          execute: async ({ fromToken, toToken, amount }) => {
            const resolved = await resolveAmountToTokenUnits(fromToken, amount, internalBaseUrl)
            if ('error' in resolved) return { error: resolved.error }

            const result = await quoteSwapService({
              sellToken: fromToken,
              buyToken: toToken,
              amount: resolved.amount,
            })
            if (!result.ok) return { error: result.error }
            return formatQuoteForModel(result.quote)
          },
        }),

        // Hypothetical "what would I get" — identical data, framed as a simulation
        simulateSwap: tool({
          description:
            'Simulate a swap without any commitment to answer "what would I get for X?" or "how much ETH is N tokens worth?". Returns the same real routing data as quoteSwap but never leads to execution. Prefer this for purely hypothetical questions.',
          inputSchema: z.object({
            fromToken: z.string().describe('Token to sell: symbol or 0x address.'),
            toToken: z.string().describe('Token to buy: symbol or 0x address.'),
            amount: z.string().describe('Amount in token units, or USD with a $ prefix.'),
          }),
          execute: async ({ fromToken, toToken, amount }) => {
            const resolved = await resolveAmountToTokenUnits(fromToken, amount, internalBaseUrl)
            if ('error' in resolved) return { error: resolved.error }
            const result = await quoteSwapService({
              sellToken: fromToken,
              buyToken: toToken,
              amount: resolved.amount,
            })
            if (!result.ok) return { error: result.error }
            return { ...formatQuoteForModel(result.quote), hypothetical: true }
          },
        }),

        // Recent on-chain activity for the connected wallet (Base)
        getTransactionHistory: tool({
          description:
            "Get the user's recent on-chain activity on Base: sends and receives of ETH, ERC-20 tokens, and NFTs, with direction, asset, amount, counterparty, and timestamp. Use for 'my recent transactions', 'my history', 'what did I send'. Address is already known.",
          inputSchema: z.object({
            limit: z
              .number()
              .nullable()
              .describe('How many recent transfers to return (default 8, max 15).'),
          }),
          execute: async ({ limit }) => {
            const n = Math.min(Math.max(limit ?? 8, 1), 15)
            return await getAssetTransfers(walletAddress, n)
          },
        }),

        // Current Base gas + network condition
        getGasStatus: tool({
          description:
            "Get current Base network gas price in gwei, the network condition (very low/low/moderate/elevated), and an estimated cost for a typical swap in ETH and USD. Use before trades or when asked about gas.",
          inputSchema: z.object({}),
          execute: async () => {
            return await getGasStatus()
          },
        }),

        // Resolve a token symbol/name to its Base contract
        searchToken: tool({
          description:
            "Resolve a token by symbol or name to its Base contract address, current price, and liquidity. Use to identify an unknown token or fetch its contract. Returns up to 5 matches on Base.",
          inputSchema: z.object({
            query: z.string().describe('Token symbol or name to search, e.g. "BRETT", "aerodrome", "$DEGEN".'),
          }),
          execute: async ({ query }) => {
            return await searchTokenOnBase(query)
          },
        }),

        // Richer portfolio breakdown with allocation percentages
        getPortfolioBreakdown: tool({
          description:
            "Get a richer breakdown of the user's Base portfolio: each holding's USD value AND its percentage of the total, the single biggest holding, and a concentration note. Use for 'how is my portfolio split', 'my biggest bag', 'am I too concentrated'. Address is already known.",
          inputSchema: z.object({}),
          execute: async () => {
            try {
              const response = await callRouteInProcess(() => import('@/app/api/wallet/tokens/route'), `${internalBaseUrl}/api/wallet/tokens?address=${walletAddress}`)
              const data = await response.json()
              if (data.error) return { error: data.error }
              const tokens = (data.tokens || []).filter((t: any) => (t.balanceUSD || 0) > 0)
              const total = tokens.reduce((s: number, t: any) => s + (t.balanceUSD || 0), 0)
              if (total <= 0) return { totalValueUSD: '$0.00', holdings: [], note: 'No valued holdings found.' }
              const holdings = tokens
                .map((t: any) => ({
                  symbol: t.symbol,
                  balance: Number.parseFloat(t.balance).toFixed(4),
                  valueUSD: Number((t.balanceUSD || 0).toFixed(2)),
                  percent: Number((((t.balanceUSD || 0) / total) * 100).toFixed(1)),
                }))
                .sort((a: any, b: any) => b.valueUSD - a.valueUSD)
                .slice(0, 12)
              const biggest = holdings[0]
              const note =
                biggest && biggest.percent >= 60
                  ? `Concentrated: ${biggest.percent}% sits in ${biggest.symbol}.`
                  : 'Reasonably diversified across holdings.'
              return {
                totalValueUSD: `$${total.toFixed(2)}`,
                biggestHolding: biggest ? `${biggest.symbol} (${biggest.percent}%)` : null,
                holdings,
                note,
              }
            } catch (error) {
              console.error('[v0] getPortfolioBreakdown error:', error)
              return { error: 'Failed to read your lily pad breakdown.' }
            }
          },
        }),

        /**
         * Executable swap. Validates everything server-side and returns a
         * `swapConfirm` payload that the CLIENT renders as a confirm card.
         *
         * This NEVER signs or broadcasts. The user signs in their own wallet
         * after reviewing the card. No private key is used here.
         */
        executeSwap: tool({
          description:
            "Set up a swap the user actually wants to DO. Validates their on-chain balance and gas, fetches a live route, then returns a confirmation card the user taps to sign in their own wallet. Use this when the user clearly wants to trade (e.g. 'swap 0.01 ETH for TOBY', 'buy $20 of TOBY', 'sell half my ETH'). Works with any Base token by symbol or contract address. You do NOT need to send them to the Trade tab — the card appears right in the chat. Never claim the swap is complete; the user must still confirm and sign.",
          inputSchema: z.object({
            fromToken: z.string().describe('Token to sell: symbol or 0x contract address.'),
            toToken: z.string().describe('Token to buy: symbol or 0x contract address.'),
            amount: z
              .string()
              .describe('Amount to sell in token units (e.g. "0.01") or USD if prefixed with $ (e.g. "$50").'),
            slippagePercent: z
              .number()
              .nullable()
              .describe('Slippage tolerance in percent. Null = 1%. Use 0.5 for stables, 2-3 for thin memecoins. Capped at 5%.'),
          }),
          execute: async ({ fromToken, toToken, amount, slippagePercent }) => {

            const resolved = await resolveAmountToTokenUnits(fromToken, amount, internalBaseUrl)
            if ('error' in resolved) return { error: resolved.error }

            const sellTok = await resolveTradeToken(fromToken)
            if (!sellTok) return { error: `Could not find a Base token matching "${fromToken}".` }

            // Real on-chain balance + gas-buffer check before offering to trade.
            let amountRaw: bigint
            try {
              amountRaw = parseUnits(resolved.amount, sellTok.decimals)
            } catch {
              return { error: `"${amount}" is not a valid amount.` }
            }
            const balanceCheck = await validateBalance({
              sellToken: sellTok,
              amountRaw: amountRaw.toString(),
              wallet: walletAddress,
            })
            if (!balanceCheck.ok) return { error: balanceCheck.error, canRetryWithLessAmount: true }

            const result = await quoteSwapService({
              sellToken: fromToken,
              buyToken: toToken,
              amount: resolved.amount,
            })
            if (!result.ok) return { error: result.error }

            const q = result.quote
            const slippageBps = agentSlippageBps(slippagePercent)

            return {
              // The client watches for this marker to render the confirm card.
              action: 'swapConfirm',
              awaitingUserConfirmation: true,
              sell: q.sell,
              buy: q.buy,
              priceImpactPct: q.priceImpactPct,
              priceImpactSource: q.priceImpactSource,
              impactLevel: q.impactLevel,
              gasUsd: q.gasUsd,
              rate: q.rate,
              hops: q.hops,
              feeBps: q.feeBps,
              feeAmount: q.feeAmount,
              slippageBps,
              warnings: q.warnings,
              requiresConfirmation: q.requiresConfirmation,
              sellTrust: q.sellTrust,
              buyTrust: q.buyTrust,
              sellSecurity: q.sellSecurity,
              buySecurity: q.buySecurity,
              wallet: walletAddress,
              // Passed back to /api/swap/build when the user taps Confirm.
              routeSummary: q.routeSummary,
              plainWords: explainSwapCard({ ...q, slippageBps } as any),
              note:
                'A confirmation card is now shown in the chat. The user must review and sign in their own wallet — this is NOT yet executed.',
            }
          },
        }),

        // Find ANY Base token by symbol, name, or contract address
        searchBaseToken: tool({
          description:
            'Search for ANY token on Base by symbol, name, or contract address. Returns the contract, price, liquidity, 24h volume, FDV, 24h change, and a risk rating with warnings. Use to discover tokens, resolve an unknown ticker, or verify a contract address before trading. Curated ecosystem tokens are always returned first so scam clones cannot impersonate them.',
          inputSchema: z.object({
            query: z.string().describe('Symbol, name, or 0x contract address, e.g. "BRETT", "aerodrome", "0x532f...".'),
            limit: z.number().nullable().describe('Max results, default 5, max 10.'),
          }),
          execute: async ({ query, limit }) => {
            const n = Math.min(Math.max(limit ?? 5, 1), 10)
            const tokens = await searchTokens(query, n)
            if (tokens.length === 0) {
              return { error: `No Base token found matching "${query}".` }
            }
            return { count: tokens.length, tokens: await (async () => { const L = await getListings(tokens.map((x) => x.address)); return tokens.map((x) => formatTokenForModel(x, L)) })() }
          },
        }),

        // Deep dive on a single token
        getTokenDetails: tool({
          description:
            'Get full market detail for one specific Base token: price, liquidity, 24h volume, FDV, 24h change, number of trading pairs, top DEX venue, and pair age. Use when the user wants to know more about a specific token before trading it.',
          inputSchema: z.object({
            token: z.string().describe('Token symbol or 0x contract address.'),
          }),
          execute: async ({ token }) => {
            const resolved = await resolveTradeToken(token)
            if (!resolved) return { error: `Could not find a Base token matching "${token}".` }
            const info = resolved.info ?? (await getTokenInfo(resolved.address))
            if (!info) {
              return {
                symbol: resolved.symbol,
                address: resolved.address,
                decimals: resolved.decimals,
                note: 'This token is a valid contract but has no indexed market data on Base.',
              }
            }
            return formatTokenForModel(info, await getListings([info.address]))
          },
        }),

        // What's moving on Base right now
        getTrendingTokens: tool({
          description:
            "Get tokens currently seeing the most 24h trading volume on Base. Use for 'what's trending', 'what's hot on Base', 'what should I look at'. Always remind the user that high volume is not a buy signal.",
          inputSchema: z.object({
            limit: z.number().nullable().describe('How many tokens, default 6, max 10.'),
          }),
          execute: async ({ limit }) => {
            const n = Math.min(Math.max(limit ?? 6, 1), 10)
            const tokens = await fetchTrending(n)
            return {
              count: tokens.length,
              tokens: await (async () => { const L = await getListings(tokens.map((x) => x.address)); return tokens.map((x) => formatTokenForModel(x, L)) })(),
              disclaimer: 'High volume reflects activity, not quality. Not financial advice.',
            }
          },
        }),

        // Safety assessment before trading something unknown
        checkTokenSafety: tool({
          description:
            'Assess how risky a Base token is before trading: liquidity depth, 24h volume, pair count, pair age, and external listings (Coinbase, CMC, CoinGecko, DexScreener). Returns a risk level (safe/moderate/risky/dangerous/unknown) plus specific warnings. Use whenever the user wants to trade an unfamiliar token, or asks "is X safe" or "is this a scam".',
          inputSchema: z.object({
            token: z.string().describe('Token symbol or 0x contract address to check.'),
          }),
          execute: async ({ token }) => {
            const resolved = await resolveTradeToken(token)
            if (!resolved) {
              return {
                error: `Could not find "${token}" on Base. If you have a contract address, paste it directly — an unfindable token is itself a serious warning sign.`,
              }
            }
            const info = resolved.info ?? (await getTokenInfo(resolved.address))
            if (!info) {
              return {
                symbol: resolved.symbol,
                address: resolved.address,
                riskLevel: 'unknown',
                warnings: ['No market data available. Cannot assess liquidity or trading history.'],
                trust: tokenTrust({ address: resolved.address, symbol: resolved.symbol, riskLevel: 'unknown', listing: await getListing(resolved.address) }),
              }
            }
            return {
              symbol: info.symbol,
              address: info.address,
              riskLevel: info.riskLevel,
              inAppCuratedList: info.isCurated,
              isEcosystemToken: info.isEcosystem,
              liquidityUSD: info.liquidityUsd,
              volume24hUSD: info.volume24hUsd,
              pairCount: info.pairCount,
              warnings: info.warnings,
              ...(await (async () => {
                const listing = await getListing(info.address)
                const trust = tokenTrust({ address: info.address, symbol: info.symbol, listing, riskLevel: info.riskLevel, warnings: info.warnings })
                return { verification: `${trust.level} (${listingSummary(listing)})`, trust }
              })()),
              disclaimer:
                'This is a liquidity/market-structure heuristic only. It cannot detect every honeypot, mint function, or malicious transfer tax. Always verify the contract yourself.',
            }
          },
        }),

        // The user's TobyWorld NFT vault (Lore, Seeds, Taboshi, Land Deeds)
        getMyNfts: tool({
          description:
            "Get the user's TobyWorld NFT holdings on Base across ALL their wallets (the connected wallet plus every wallet saved in their vault): Land Deeds (lore lands), Taboshi, Taboshi Seeds, and Lore chapters, de-duplicated, with per-collection counts, which wallet holds what, and rarity ranks where available. Sealed (unrevealed) deeds/lore are excluded unless includeSealed is true. Use for 'my NFTs', 'my vault', 'my land deeds', 'my seeds'.",
          inputSchema: z.object({
            includeSealed: z.boolean().nullable().describe('Include sealed/unrevealed Land Deeds and Lore. Default false; only set true if the user asks about sealed tokens.'),
          }),
          execute: async ({ includeSealed }) => {
            try {
              const wallets = userWallets
              const data: any = await fetchTobyworldNfts(wallets.map((w) => w.address), attachRarity)
              const labelOf = (addr: string) => {
                const w = wallets.find((x) => x.address === String(addr).toLowerCase())
                return w ? `${w.label} (${w.address.slice(0, 6)}…${w.address.slice(-4)})` : addr
              }
              let sealedCount = 0
              const collections = (data.collections || [])
                .map((c: any) => {
                  const all = c.items || []
                  const kept = includeSealed ? all : all.filter((n: any) => !isSealedNft(n))
                  sealedCount += all.length - all.filter((n: any) => !isSealedNft(n)).length
                  return {
                    key: c.collection.key,
                    name: c.collection.name,
                    shortName: c.collection.shortName,
                    standard: c.collection.standard,
                    uniqueCount: kept.length,
                    totalUnits: kept.reduce((t: number, n: any) => t + (n.balance || 0), 0),
                    items: kept.slice(0, 8).map((n: any) => ({
                      tokenId: n.tokenId,
                      name: n.name,
                      image: n.image,
                      balance: n.balance,
                      sealed: isSealedNft(n),
                      rarityRank: n.rarity?.rank ?? null,
                      rarityOutOf: n.rarity?.outOf ?? null,
                      heldIn: (n.holders || []).filter((h: any) => h.balance > 0).map((h: any) => labelOf(h.address)),
                    })),
                    itemsOmitted: Math.max(0, kept.length - 8),
                  }
                })
                .filter((c: any) => c.totalUnits > 0)

              // Per-wallet breakdown: connected vs vault wallets.
              const perWallet = (addr: string) => {
                const cols = (data.collections || [])
                  .map((c: any) => {
                    const mine = (c.items || [])
                      .filter((n: any) => includeSealed || !isSealedNft(n))
                      .map((n: any) => ({ n, bal: (n.holders || []).find((h: any) => String(h.address).toLowerCase() === addr)?.balance || 0 }))
                      .filter((x: any) => x.bal > 0)
                    return {
                      key: c.collection.key,
                      name: c.collection.name,
                      uniqueCount: mine.length,
                      totalUnits: mine.reduce((t: number, x: any) => t + x.bal, 0),
                      tokenIds: mine.slice(0, 8).map((x: any) => x.n.tokenId),
                    }
                  })
                  .filter((c: any) => c.totalUnits > 0)
                const ws = (data.wallets || []).find((x: any) => String(x.address).toLowerCase() === addr)
                return { wallet: labelOf(addr), label: wallets.find((x) => x.address === addr)?.label ?? null, address: addr, unavailable: ws?.unavailable || [], collections: cols, totalUnits: cols.reduce((t: number, c: any) => t + c.totalUnits, 0) }
              }
              const connectedAddr = wallets[0]?.address
              const connected = connectedAddr ? perWallet(connectedAddr) : null
              const vault = wallets.slice(1).map((w) => perWallet(w.address))
              const inBoth: string[] = []
              for (const c of data.collections || [])
                for (const n of c.items || []) {
                  if (!includeSealed && isSealedNft(n)) continue
                  const hs = (n.holders || []).filter((h: any) => h.balance > 0).map((h: any) => String(h.address).toLowerCase())
                  if (connectedAddr && hs.includes(connectedAddr) && hs.some((h: string) => h !== connectedAddr))
                    inBoth.push(`${c.collection.shortName || c.collection.name} #${n.tokenId}`)
                }
              const totalUnique = collections.reduce((t: number, c: any) => t + c.uniqueCount, 0)
              const totalUnits = collections.reduce((t: number, c: any) => t + c.totalUnits, 0)
              return {
                wallet: walletAddress,
                walletsChecked: wallets.map((w) => labelOf(w.address)),
                connected,
                vault,
                inBothConnectedAndVault: inBoth,
                combined: { totalUnique, totalUnits, collections },
                sealedExcluded: includeSealed ? 0 : sealedCount,
                unavailable: data.unavailable || [],
                hasHoldings: totalUnits > 0,
                note: 'Attribute holdings by wallet: say what is in the connected wallet, then what is in each vault wallet; mention items listed in inBothConnectedAndVault as held in both. combined = de-duplicated totals. Only state what these fields show.',
              }
            } catch (error) {
              console.error('[v0] getMyNfts error:', error)
              return { error: 'The vault door is stuck. Try again shortly.' }
            }
          },
        }),

        // Top pond dwellers by points, with the user's rank highlighted
        getLeaderboard: tool({
          description:
            "Get the Bushido Toadz leaderboards: the All-Time top pond dwellers by points plus the connected user's own All-Time position, and cycleBoard, the current Tournament Cycle board (Cycle 1 Gi and later) with weighted Cycle points, the top rows, and the user's Cycle rank. Use for 'leaderboard', 'who is winning', 'top toads', 'where do I rank vs others', 'cycle leaderboard', 'Cycle 1 standings'. Say which board each rank comes from.",
          inputSchema: z.object({
            limit: z.number().int().min(3).max(25).nullable().describe('How many top entries to return (default 10).'),
          }),
          execute: async ({ limit }) => {
            const n = limit ?? 10
            const cycleBoard = await cycleBoardForAgent(n, cycleFid)
            try {
              const res = await callRouteInProcess(
                () => import('@/app/api/leaderboard/route'),
                `${internalBaseUrl}/api/leaderboard?limit=${n}&${leaderboardMeQuery}`,
                { headers: internalAuthHeaders() },
              )
              const data = await res.json()
              if (!res.ok || !Array.isArray(data.users)) return { error: 'The leaderboard scroll is smudged. Try again shortly.', cycleBoard }

              const top = data.users.slice(0, n).map((u: any) => ({
                rank: u.rank,
                name: u.displayName || u.username || 'Anonymous Toad',
                pfpUrl: u.pfpUrl ?? null,
                points: u.points,
                streakDays: u.streakDays,
                gamesPlayed: u.gamesPlayed,
                isCurrentUser: !!u.isCurrentUser,
              }))
              const me = data.users.find((u: any) => u.isCurrentUser) ?? null

              return {
                board: 'All-Time',
                totalUsers: data.totalUsers ?? top.length,
                top,
                me: me
                  ? {
                      rank: me.rank,
                      name: me.displayName || me.username || 'You',
                      points: me.points,
                      streakDays: me.streakDays,
                    }
                  : null,
                lastUpdated: data.lastUpdated,
                cycleBoard,
              }
            } catch (error) {
              console.error('[v0] getLeaderboard error:', error)
              return { error: 'The leaderboard scroll is smudged. Try again shortly.', cycleBoard }
            }
          },
        }),

        // Today's lore scroll + a riddle
        searchLore: tool({
          description:
            "Search the stored archive of ALL original posts by @toadgod1017, @sat0ai and @ahushbeforedawn (TobyWorld lore from X), plus the matching canon facts. Use for any lore question, 'what did toadgod say about X', patience, taboshi, seeds, runes, epochs, the pond, sacred numbers, etc. Quote only returned text exactly, and cite each with its citation.label (handle, date, post id). @toadgod1017 posts are archived (the account is suspended): never give an x.com link for them. If nothing matches, say so plainly; never invent or paraphrase as if quoted.",
          inputSchema: z.object({
            query: z.string().min(2).max(120).describe('Keywords, e.g. "patience" or "taboshi seed"'),
            handle: z.string().nullable().describe('Optional: toadgod1017, sat0ai or ahushbeforedawn'),
          }),
          execute: async ({ query, handle }) => {
            const canon = searchCanon(query, 3).map(canonForModel)
            try {
              const { total, posts } = await searchLorePosts(query, 6, handle)
              const found = posts.map((p) => {
                const citation = citationFor(p.handle, p.post_id, p.posted_at)
                return { author: `@${p.handle}`, postId: p.post_id, postedAt: citation.date, text: p.text, citation, media: citation.archived ? [] : p.media?.slice(0, 2) ?? [] }
              })
              return {
                archiveSize: total,
                posts: found,
                canon,
                note: found.length || canon.length
                  ? 'Quote post text and canon "verbatim" lines exactly, each with its citation label. Do not add claims beyond these. Archived posts have no link.'
                  : 'No stored posts or canon facts matched. Say the scrolls are silent on it; optionally try another keyword. Do not invent.',
              }
            } catch {
              return { posts: [], canon, note: 'Post archive unavailable right now. Answer only from the canon entries returned here; do not invent posts.' }
            }
          },
        }),
      getDailyLore: tool({
          description:
            "Get today's TobyWorld lore scroll and today's lore riddle (question only, no answer). Use for 'lore', 'today's scroll', 'tell me a riddle', 'teach me something'. For hints or the answer, use getRiddleHint.",
          inputSchema: z.object({}),
          execute: async () => {
            const { message } = pickDailyMessage()
            const { riddle } = pickDailyRiddle()
            const src = message.source
            return {
              scroll: { title: message.title, body: message.body },
              scrollSource: src ? { kind: 'verbatim quote', handle: `@${src.handle}`, loreRow: src.postId, label: src.handle === 'toadgod1017' ? 'archived post' : `@${src.handle}` } : { kind: 'original line in the toad voice, not a quote' },
              riddle: { id: riddle.id, title: riddle.title, question: riddle.riddle },
              date: new Date().toISOString().slice(0, 10),
            }
          },
        }),

        // Stepwise riddle hints; the answer only when asked
        getRiddleHint: tool({
          description:
            "Stepwise hints for a lore riddle. level 1 = its title, 2 = its symbol, 3 = word/letter count, 4 = first letter. Start at 1 and go up one level per request. Pass the user's guess to check it (returns only right or wrong). Set revealAnswer true ONLY when the user explicitly asks for the answer.",
          inputSchema: z.object({
            riddleId: z.string().nullable().describe("Riddle id from getDailyLore. Null = today's riddle."),
            level: z.number().nullable().describe('Hint level 1-4. Null = 1.'),
            guess: z.string().nullable().describe("The user's guess, if they made one."),
            revealAnswer: z.boolean().nullable().describe('True only if the user asked for the answer.'),
          }),
          execute: async ({ riddleId, level, guess, revealAnswer }) => {
            const r = (riddleId && findRiddle(riddleId)) || pickDailyRiddle().riddle
            const out: Record<string, unknown> = riddleHint(r, level ?? 1, revealAnswer === true)
            if (guess) {
              const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(the|a|an)\b/g, ' ').trim().replace(/\s+/g, ' ')
              const g = norm(guess)
              const core = norm(r.answer.split(/[(,:]/)[0])
              out.guessCorrect = g.length > 1 && (g === core || g.includes(core) || norm(r.answer).includes(g) && g.length >= Math.min(4, core.length))
              if (out.guessCorrect) out.answer = r.answer
            }
            return out
          },
        }),

        // One token explained: badges, liquidity, scan, lore role
        explainToken: tool({
          description:
            "Explain one Base token in plain words: listing badges (Coinbase / CoinGecko / CMC / DexScreener) and verification level, liquidity, 24h volume and risk, a contract scan (honeypot/tax), and its lore role from the canon (TOBY, TABOSHI, PATIENCE, the community coin, or none). Use for 'what is X', 'explain X', 'tell me about X' when X is a token.",
          inputSchema: z.object({ token: z.string().describe('Token symbol or 0x contract address.') }),
          execute: async ({ token }) => {
            const resolved = await resolveTradeToken(token)
            if (!resolved) return { error: `Could not find "${token}" on Base. An unfindable token is itself a warning sign.` }
            const info = resolved.info ?? (await getTokenInfo(resolved.address))
            const listing = await getListing(resolved.address)
            const trust = tokenTrust({ address: resolved.address, symbol: resolved.symbol, listing, riskLevel: info?.riskLevel ?? 'unknown', warnings: info?.warnings })
            const security = await getTokenSecurity(resolved.address).catch(() => null)
            const role = tokenLoreRole(resolved.symbol, resolved.address)
            return {
              symbol: resolved.symbol,
              address: resolved.address,
              verification: `${trust.level} (${listingSummary(listing)})`,
              trust,
              market: info
                ? { priceUSD: info.priceUsd ?? null, liquidityUSD: info.liquidityUsd, volume24hUSD: info.volume24hUsd, pairCount: info.pairCount, riskLevel: info.riskLevel, warnings: info.warnings, asOf: new Date().toISOString() }
                : { note: 'No indexed market data on Base.' },
              contractScan: security,
              loreRole: role ? canonForModel(role) : { note: 'No role in the TOBYWORLD canon. Do not invent one.' },
              disclaimer: 'Listings, liquidity and a contract scan are heuristics, not guarantees. Not financial advice.',
            }
          },
        }),

        // Plain-words portfolio summary with lore tags
        getPortfolioSummary: tool({
          description:
            "Summarize the user's Base holdings in plain words: total value, top holdings with share of total, concentration, and which holdings are TOBYWORLD elements (TOBY 🟦, TABOSHI 🍃, PATIENCE 🔺) or the community coin BUSHID0TOADZ7. Use for 'summarize my portfolio', 'how is my lily pad'. Address is already known.",
          inputSchema: z.object({}),
          execute: async () => {
            try {
              const response = await callRouteInProcess(() => import('@/app/api/wallet/tokens/route'), `${internalBaseUrl}/api/wallet/tokens?address=${walletAddress}`)
              const data = await response.json()
              if (data.error) return { error: data.error }
              const tokens = (data.tokens || []).filter((t: any) => (t.balanceUSD || 0) > 0)
              const total = tokens.reduce((sum: number, t: any) => sum + (t.balanceUSD || 0), 0)
              if (total <= 0) return { totalValueUSD: '$0.00', holdings: [], summary: ['No valued holdings found on Base.'] }
              const rows = tokens
                .map((t: any) => {
                  const role = tokenLoreRole(t.symbol, t.address ?? t.contractAddress ?? null)
                  return {
                    symbol: t.symbol,
                    balance: Number.parseFloat(t.balance).toFixed(4),
                    valueUSD: Number((t.balanceUSD || 0).toFixed(2)),
                    percent: Number((((t.balanceUSD || 0) / total) * 100).toFixed(1)),
                    loreTag: role ? ({ 'toby-token': 'TOBYWORLD element 🟦', 'taboshi-token': 'TOBYWORLD element 🍃', 'patience-token': 'TOBYWORLD element 🔺', 'bushidotoadz7-coin': 'community coin (not official)' } as Record<string, string>)[role.id] : null,
                  }
                })
                .sort((a: any, b: any) => b.valueUSD - a.valueUSD)
              const top = rows.slice(0, 5)
              const elements = rows.filter((r: any) => r.loreTag?.startsWith('TOBYWORLD'))
              const elementPct = elements.reduce((sum: number, r: any) => sum + r.percent, 0)
              const summary = [
                `Total on Base: about $${total.toFixed(2)} across ${rows.length} valued token${rows.length === 1 ? '' : 's'}.`,
                `Biggest: ${top.map((r: any) => `${r.symbol} ${r.percent}%`).join(', ')}.`,
                top[0]?.percent >= 60 ? `Concentrated: ${top[0].percent}% sits in ${top[0].symbol}.` : 'Spread across several holdings.',
                elements.length ? `TOBYWORLD elements: ${elements.map((r: any) => r.symbol).join(', ')} (${elementPct.toFixed(1)}% of the total).` : 'No TOBYWORLD elements (TOBY, TABOSHI, PATIENCE) held in this wallet.',
              ]
              return { totalValueUSD: `$${total.toFixed(2)}`, holdings: top, summary, asOf: new Date().toISOString(), note: 'Connected wallet only; NFTs are in getMyNfts. Not financial advice.' }
            } catch (error) {
              console.error('[v0] getPortfolioSummary error:', error)
              return { error: 'Failed to read your lily pad.' }
            }
          },
        }),

        // Decode a transaction hash in plain language
        explainTransaction: tool({
          description:
            'Explain what a Base transaction did in plain language, given its hash. Reports status, from/to, ETH value, gas spent, block, and age. Use when the user pastes a tx hash or asks "what did this transaction do".',
          inputSchema: z.object({
            txHash: z.string().describe('The 0x-prefixed 66-character transaction hash.'),
          }),
          execute: async ({ txHash }) => {
            return await explainTx(txHash)
          },
        }),
      },
      // AI SDK 6: multi-step tool loops are controlled by stopWhen, NOT maxSteps.
      // Without this, the model stops right after a tool call and never produces a
      // final text answer incorporating the tool result (chat appears to stall).
      // Raised from 6: the trading tools chain more steps (resolve token ->
      // check safety -> quote -> validate balance -> answer), and 6 caused the
      // model to run out of steps before producing a final answer.
      stopWhen: stepCountIs(12),
      // Track every tool the agent invokes (fire-and-forget analytics).
      onStepFinish: (step) => {
        try {
          for (const call of step.toolCalls ?? []) {
            void track.agentToolCall(actorFid, walletAddress, call.toolName, {
              args: call.input ?? {},
            })
            // Mirror swap-intent tool calls into the swap category for clean funnels.
            if (call.toolName === 'quoteSwap' || call.toolName === 'simulateSwap') {
              void track.swapQuote(actorFid, walletAddress, { source: 'agent', ...(call.input as object) })
            } else if (call.toolName === 'executeSwap') {
              void track.swapPrepared(actorFid, walletAddress, { ...(call.input as object) })
            } else if (call.toolName === 'getTransactionHistory') {
              void track.walletView(actorFid, walletAddress, 'tx_history_viewed')
            } else if (call.toolName === 'getGasStatus') {
              void track.walletView(actorFid, walletAddress, 'gas_checked')
            } else if (call.toolName === 'getPortfolioBreakdown') {
              void track.walletView(actorFid, walletAddress, 'portfolio_viewed')
            } else if (call.toolName === 'getWalletBalances') {
              void track.walletView(actorFid, walletAddress, 'balances_viewed')
            }
          }
        } catch (e) {
          console.warn('[v0] onStepFinish tracking error:', e instanceof Error ? e.message : e)
        }
      },
    })

    return result.toUIMessageStreamResponse({
      originalMessages: messages,
      consumeSseStream: consumeStream,
      // Never leak provider internals to the client; map to friendly, stable codes.
      onError: (err) => {
        const msg = err instanceof Error ? err.message : String(err)
        console.error('[v0] Toad agent stream error:', msg)
        if (/rate limit|429|too many/i.test(msg)) return 'rate_limited: The pond is crowded. Give the toad a minute, then ask again.'
        // Model/provider unavailable (e.g. the configured model is not usable on this account).
        // Say so plainly instead of the generic mist line; never echo provider details.
        if (/free tier|does not have access to this model|model .*(not found|unavailable|does not exist)|insufficient|credit|quota|billing|payment required|402|503|overloaded|no auth|unauthenticated|invalid api key|401/i.test(msg))
          return 'model_unavailable: The toad cannot reach its oracle right now. This is on our side, not your wallet. Try again later.'
        return 'stream_error: The mist swallowed that reply.'
      },
    })
  } catch (error) {
    console.error('[v0] Toad agent error:', error)
    console.error('[v0] Error stack:', error instanceof Error ? error.stack : 'No stack')
    return NextResponse.json(
      {
        error: 'Failed to process request',
      },
      { status: 500 },
    )
  }
}
