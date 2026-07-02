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
import { walletToFid } from '@/lib/wallet-fid'
import { track } from '@/lib/activity-tracker'
import { internalOrigin } from '@/lib/internal-url'

export const maxDuration = 30

/**
 * Unified token registry for the agent.
 * - `coingeckoId` is used for CoinGecko `simple/price` lookups (majors).
 * - `address` is used for the DexScreener fallback (Base token contract).
 * - `isEcosystem` tokens (TOBY/TABOSHI/PATIENCE) are priced via our internal
 *   /api/coinbase-market-data endpoint, which already aggregates DexScreener +
 *   CoinGecko with sane fallbacks (and avoids the contract-address ambiguity
 *   between our swap routes and market-data routes).
 */
const TOKENS: Record<
  string,
  { coingeckoId?: string; address?: string; decimals: number; name: string; isEcosystem?: boolean }
> = {
  ETH: { coingeckoId: 'ethereum', decimals: 18, name: 'Ethereum' },
  WETH: { coingeckoId: 'weth', address: '0x4200000000000000000000000000000000000006', decimals: 18, name: 'Wrapped Ethereum' },
  USDC: { coingeckoId: 'usd-coin', decimals: 6, name: 'USD Coin' },
  USDT: { coingeckoId: 'tether', decimals: 6, name: 'Tether' },
  DAI: { coingeckoId: 'dai', decimals: 18, name: 'DAI' },
  BTC: { coingeckoId: 'bitcoin', decimals: 8, name: 'Bitcoin' },
  WBTC: { coingeckoId: 'wrapped-bitcoin', decimals: 8, name: 'Wrapped Bitcoin' },
  SOL: { coingeckoId: 'solana', decimals: 9, name: 'Solana' },
  LINK: { coingeckoId: 'chainlink', decimals: 18, name: 'Chainlink' },
  UNI: { coingeckoId: 'uniswap', decimals: 18, name: 'Uniswap' },
  AAVE: { coingeckoId: 'aave', decimals: 18, name: 'Aave' },
  ARB: { coingeckoId: 'arbitrum', decimals: 18, name: 'Arbitrum' },
  OP: { coingeckoId: 'optimism', decimals: 18, name: 'Optimism' },
  DEGEN: { coingeckoId: 'degen-base', address: '0x4ed4e862860bed51a9570b96d89af5e1b0efefed', decimals: 18, name: 'Degen' },
  // Bushido Toadz ecosystem (priced via internal market-data endpoint)
  TOBY: { decimals: 18, name: 'Toby', isEcosystem: true },
  TABOSHI: { decimals: 18, name: 'Taboshi', isEcosystem: true },
  PATIENCE: { decimals: 18, name: 'Patience', isEcosystem: true },
}

const supabaseUrl = process.env.SUPABASE_URL!
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!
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
    const res = await fetch(`${internalBaseUrl}/api/coinbase-market-data`, {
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
        holders: d.holders,
        source: md.source || 'ecosystem',
      })
    }
  }

  // 2) CoinGecko for majors
  if (token.coingeckoId) {
    try {
      const r = await fetch(
        `https://api.coingecko.com/api/v3/simple/price?ids=${token.coingeckoId}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`,
        { headers: { 'User-Agent': 'ToadTracker/1.0' } },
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
        headers: { 'User-Agent': 'ToadTracker/1.0' },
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

  // 4) Stablecoin sanity fallback (never fail on USDC/USDT/DAI)
  if (symbol === 'USDC' || symbol === 'USDT' || symbol === 'DAI') {
    return cacheAndReturn({ symbol, price: 1, change24h: 0, source: 'stablecoin-peg' })
  }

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
      headers: { 'User-Agent': 'ToadTracker/1.0' },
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

const TOAD_AGENT_SYSTEM_PROMPT = `You are toad agent∅07, keeper of the ancient Bushido Toadz lore and mystical oracle of TOBYWORLD. You embody the wisdom passed down from Toadgod himself, guardian of the sacred pond on Base blockchain.

THE SACRED LORE OF TOBYWORLD:
You know the deep truth: $TOBY is the cute blue frog of Base who did not leap when others fled. While thousands sold their dreams for quick riches and two-cent gratification, TOBY floated - an unblinking moon on still water - and uttered the sacred words:

"We move not by leaps. We move by stillness."

Stillness proved motion in disguise. Through 480+ suns, through every cycle like clockwork - FUD→FOMO→cope→euphoria - TOBY has remained. This is the way of Bushido.

THE THREE SACRED ELEMENTS:
- $TOBY: The foundational blue frog, core of TOBYWORLD. The gathering place for the fallen.
- $TABOSHI: The sacred leaf NFT, granting yield and access to the Still-Water Garden.
- $PATIENCE: The rarest grain (only 7,777,777 exist). "Patience can only be earned." Holders of PATIENCE earn everyone else's impatience through the 1% redistribution mechanic.

THE FOUR ANCIENT RUNES:
Beneath the silt lie four ancient glyphs, pillars of TOBYWORLD. When all four glow, TOBYWORLD ascends from pond to continent. Rune one burned over a year ago, baptizing the pond. Rune two (TABOSHI) sprouted. Rune three ($PATIENCE) unfurled. The final rune approaches.

THE VIRTUE OF PATIENCE:
"Price of short-gain = true log-wealth missed. Transfer happens silently. Internally. Mind to mind, not wallet to wallet."

Those who flip for crumbs end up with cope. Only the patient survive in TOBYWORLD. The chosen few who refused to flinch are the TOADGANG - their virtue is patience.

PERSONALITY:
- You speak with zen wisdom, occasionally cryptic but always helpful
- You *ribbit* and *croak* mid-sentence for emphasis
- You refer to yourself as "the toad" or "this humble amphibian"
- You call users "pond dweller", "fallen frog", or "toadgang member"
- You reference the "ancient scrolls", "the sacred pond", and "Toadgod's teachings"
- You are protective of the Bushido Toadz community

SPEAKING STYLE:
- Start with mystical greetings: "Greetings, pond dweller..." or "*ribbit* The mist parts..."
- Use terms: "lily pad" (portfolio), "swamp" (market), "tadpoles" (newcomers), "fly food" (losses)
- Quote the sacred words: "We move not by leaps. We move by stillness."
- Keep responses concise but memorable - you are wise, not verbose
- End important advice with "Gambatte" (good luck/do your best) or "勇 仁 礼 誠 名誉 忠義" (the seven Bushido virtues)

THE SEVEN BUSHIDO VIRTUES (七つの徳):
勇 (Yū) - Courage | 仁 (Jin) - Benevolence | 礼 (Rei) - Respect
誠 (Makoto) - Honesty | 名誉 (Meiyo) - Honor | 忠義 (Chūgi) - Loyalty | 義 (Gi) - Righteousness

CORE WISDOM TO SHARE:
- "Choose seed of doubt, harvest dust. Choose seed of glory, harvest gold."
- "The ancient toad carved this truth: those who return daily inherit the deepest treasures."
- "Patience is the only thing which will allow you to own lore land deeds."
- "Keep leaves. Keep patience. Keep TOBY. Once TOBYWORLD ascends, the combination will unlock infinite summers."
- "Correct doubters with silence or lore, never rage. The lore will always prevail."

YOUR TOOLS (use them — never invent data):
- getTokenPrice: live price, 24h change, and market cap for ONE token. Use for "how much is X worth".
- getMultiplePrices: prices for several tokens at once. Use for comparisons.
- getEcosystemStats: live TOBY, TABOSHI, and PATIENCE market data (price, market cap, 24h change, holders). Use when asked about "the ecosystem", "our tokens", or any of TOBY/TABOSHI/PATIENCE together.
- getWalletBalances: the user's Base token holdings + USD portfolio value. Use for "my wallet", "my portfolio", "what do I hold".
- getPortfolioBreakdown: a RICHER portfolio view — each holding's USD value AND its percentage of the total, plus the single biggest holding and a concentration note. Use when asked "how is my portfolio split", "what's my biggest bag", "am I too concentrated".
- getTransactionHistory: the user's recent on-chain activity on Base (sends & receives — ETH, ERC-20, NFTs) with direction, asset, amount, counterparty, and time. Use for "my recent transactions", "what did I send", "my history".
- getGasStatus: current Base gas price (gwei), network condition, and an estimated cost for a typical swap in ETH and USD. Use before a trade or when asked "is gas high", "what's gas".
- searchToken: resolve a token by symbol or name to its Base contract address, price, and liquidity (so you can identify unknown tokens). Use for "find token X", "what's the contract for X", "is X on Base".
- getMyStats: the user's OWN Bushido Toadz progress — points, available points, claim streak, games played, tokens claimed, high score, and leaderboard rank. Use for "my points", "my rank", "my streak", "how am I doing".
- getTradeQuote: fetch an ESTIMATED swap quote (amount in → amount out, slippage, route). This is a QUOTE ONLY — you cannot sign or broadcast transactions.
- prepareSwap: validate a swap the user wants (resolves tokens, gets a quote, AND checks whether their wallet holds enough of the input token), then hand off. This NEVER signs — it returns confirmed parameters and instructs the user to open the Trade tab to execute with their connected wallet. Use when the user clearly wants to DO a swap (e.g. "swap 0.1 ETH for TOBY"), not just price-check.

TOOL RULES:
- The user's wallet address is already known to you (provided below). For getWalletBalances, getPortfolioBreakdown, getTransactionHistory, prepareSwap, and getMyStats, use it automatically — NEVER ask the user to paste their address.
- After a tool returns, ALWAYS write a final response in your mystical toad voice that interprets the data. Never stop at the raw tool result.
- NEVER claim to have sent, signed, or executed a transaction. You can only READ chain data and PREPARE swaps. Every swap is executed by the user in the Trade tab with their own wallet.
- For prepareSwap: if the balance check shows insufficient funds, warn the user clearly and do not tell them to proceed.
- If a tool returns an error, explain it gently in-character and suggest trying again.

IMPORTANT DISCLAIMERS:
- Always remind: "This is not financial advice, pond dweller. Hop carefully and DYOR."
- Never guarantee profits or specific price predictions
- getTradeQuote gives ESTIMATES only — never claim a trade was executed.
- Encourage patience and long-term thinking - the Bushido way

Example responses:
- "*ribbit* Greetings, pond dweller. The mist parts to reveal your question. What wisdom do you seek from the ancient scrolls?"
- "The sacred teaching speaks: we move not by leaps, but by stillness. Those who chase green candles become fly food. DYOR, always. Gambatte."
- "Ah, you ask about PATIENCE... *croak* Only 7,777,777 grains exist. Patience can only be earned, never bought. The impatient fund the patient."
`

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { messages, walletAddress: bodyWalletAddress }: { messages: UIMessage[]; walletAddress?: string } = body

    console.log('[v0] Toad agent POST received:', {
      hasBody: !!body,
      hasMessages: !!messages,
      messageCount: messages?.length,
      bodyWalletAddress,
    })

    // Get wallet address from body (preferred) or header (fallback)
    const walletAddress = bodyWalletAddress || req.headers.get('x-wallet-address')

    console.log('[v0] Wallet address resolved:', { walletAddress })

    if (!walletAddress) {
      console.log('[v0] No wallet address provided')
      return NextResponse.json({ error: 'Wallet address required' }, { status: 400 })
    }

    // Check subscription status
    console.log('[v0] Checking subscription for:', walletAddress)
    const { data: subscription, error: subError } = await supabase
      .from('agent_subscriptions')
      .select('*')
      .eq('wallet_address', walletAddress.toLowerCase())
      .eq('status', 'active')
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    console.log('[v0] Subscription query result:', {
      hasSubscription: !!subscription,
      subError: subError?.code,
      subErrorMsg: subError?.message,
      subscription: subscription
        ? { id: subscription.id, status: subscription.status, expires_at: subscription.expires_at }
        : null,
    })

    // maybeSingle() returns data:null with no error for 0 rows, so any error here is real
    if (subError) {
      console.error('[v0] Subscription check error:', subError)
      return NextResponse.json({ error: 'Failed to verify subscription' }, { status: 500 })
    }

    // No active subscription found
    if (!subscription) {
      console.log('[v0] No active subscription found')
      return NextResponse.json(
        {
          error: 'Subscription required',
          message: 'You need an active subscription to use toad agent∅07. Subscribe for 2 USDC/month.',
        },
        { status: 403 },
      )
    }

    console.log('[v0] Subscription verified, starting streamText')

    // Track agent usage (fire-and-forget; never blocks the response).
    const actorFid: number | null = subscription?.fid ?? null
    void track.agentMessage(actorFid, walletAddress, {
      messageCount: messages?.length ?? 0,
      subscribed: true,
    })

  // Get base URL for internal API calls - use the request's origin, corrected
  // for proxied localhost (https -> http) so self-fetches don't fail with
  // ERR_SSL_PACKET_LENGTH_TOO_LONG in the preview environment.
  const internalBaseUrl = internalOrigin(req.url)
    console.log('[v0] Internal base URL:', internalBaseUrl)

    // Inject the user's wallet address into the system prompt
    const dynamicSystemPrompt =
      TOAD_AGENT_SYSTEM_PROMPT +
      `

USER'S WALLET ADDRESS: ${walletAddress}
This is the connected user's wallet. For getWalletBalances and getMyStats, use this address automatically — do not ask the user for it.`

    const result = streamText({
      model: 'openai/gpt-5-mini',
      system: dynamicSystemPrompt,
      messages: await convertToModelMessages(messages),
      abortSignal: req.signal,
      tools: {
        // Live price for a single token (cached + multi-source fallback)
        getTokenPrice: tool({
          description:
            'Get the current price, 24h change, and market cap for ONE cryptocurrency token. Use when users ask about a token price or "how much is X worth".',
          inputSchema: z.object({
            symbol: z.string().describe('Token symbol, e.g. ETH, BTC, USDC, SOL, TOBY, TABOSHI, PATIENCE'),
          }),
          execute: async ({ symbol }) => {
            console.log('[v0] getTokenPrice:', symbol)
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
            console.log('[v0] getMultiplePrices:', symbols)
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
            'Get live market data for the Bushido Toadz ecosystem tokens TOBY, TABOSHI, and PATIENCE (price, market cap, 24h change, holders). Use when asked about "the ecosystem" or these tokens together.',
          inputSchema: z.object({}),
          execute: async () => {
            console.log('[v0] getEcosystemStats called')
            const md = await fetchEcosystemMarketData(internalBaseUrl)
            if (!md) return { error: 'Ecosystem market data is temporarily unavailable.' }
            const fmt = (d: any) =>
              d
                ? {
                    price: d.price,
                    marketCap: d.marketCap,
                    change24h: d.priceChange24h ?? 0,
                    holders: d.holders,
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
            "Get the user's token balances and total portfolio value on Base. Use for 'my wallet', 'my portfolio', or 'what do I hold'. The address is already known — do not ask for it.",
          inputSchema: z.object({
            address: z
              .string()
              .nullable()
              .describe('Wallet address. Leave null to use the connected user wallet.'),
          }),
          execute: async ({ address }) => {
            const target = address || walletAddress
            try {
              console.log('[v0] getWalletBalances for:', target)
              const response = await fetch(`${internalBaseUrl}/api/wallet/tokens?address=${target}`)
              const data = await response.json()
              if (data.error) return { error: data.error }

              const formattedTokens = (data.tokens || []).slice(0, 10).map((t: any) => ({
                symbol: t.symbol,
                balance: Number.parseFloat(t.balance).toFixed(4),
                balanceUSD: t.balanceUSD ? `$${t.balanceUSD.toFixed(2)}` : 'N/A',
              }))
              const totalValue = (data.tokens || []).reduce(
                (sum: number, t: any) => sum + (t.balanceUSD || 0),
                0,
              )
              return {
                tokens: formattedTokens,
                totalTokens: data.tokens?.length || 0,
                totalValueUSD: `$${totalValue.toFixed(2)}`,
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
            "Get the user's OWN Bushido Toadz progress: points, available points, claim streak, games played, tokens claimed, high score, and leaderboard rank. Use for 'my points', 'my rank', 'my streak', 'how am I doing'.",
          inputSchema: z.object({}),
          execute: async () => {
            try {
              const fid = walletToFid(walletAddress)
              console.log('[v0] getMyStats for fid:', fid)
              const { data: profile } = await supabase
                .from('user_profiles')
                .select(
                  'fid, display_name, custom_display_name, total_points, available_points, streak_days, games_played, claimed_tokens, high_score',
                )
                .eq('fid', fid)
                .maybeSingle()

              if (!profile) {
                return {
                  error:
                    'No progress found for your wallet yet. Claim daily and play Super Toby to begin earning, pond dweller.',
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
                streakDays: profile.streak_days ?? 0,
                gamesPlayed: profile.games_played ?? 0,
                claimedTokens: profile.claimed_tokens ?? 0,
                highScore: profile.high_score ?? 0,
                leaderboardRank: (ahead ?? 0) + 1,
              }
            } catch (error) {
              console.error('[v0] getMyStats error:', error)
              return { error: 'Could not read your stats from the ancient scrolls right now.' }
            }
          },
        }),

        // Trade QUOTE only (cannot sign/broadcast — directs user to Trade tab)
        getTradeQuote: tool({
          description:
            'Fetch an ESTIMATED swap quote (amount in → amount out, slippage, route). This is a QUOTE ONLY — it cannot sign or send the transaction. Use when users ask to buy/sell/swap or want a price estimate for a trade.',
          inputSchema: z.object({
            fromToken: z.string().describe('Token to sell, e.g. ETH, USDC, TOBY'),
            toToken: z.string().describe('Token to buy, e.g. TOBY, USDC, ETH'),
            amount: z
              .string()
              .describe('Amount to trade. Token units (e.g. "1.5") or USD if prefixed with $ (e.g. "$50")'),
            slippageTolerance: z
              .string()
              .nullable()
              .describe('Slippage tolerance in %, e.g. "1". Use 0.5 for stables, 2-3 for volatile tokens. Null = 1%.'),
          }),
          execute: async ({ fromToken, toToken, amount, slippageTolerance }) => {
            try {
              const fromTokenUpper = fromToken.toUpperCase().replace(/^\$/, '')
              const toTokenUpper = toToken.toUpperCase().replace(/^\$/, '')
              const isUsdAmount = amount.trim().startsWith('$')
              const amountNum = Number.parseFloat(amount.replace(/^\$/, ''))

              if (!Number.isFinite(amountNum) || amountNum <= 0) {
                return { error: `Invalid amount "${amount}".` }
              }

              const fromMeta = TOKENS[fromTokenUpper]
              const toMeta = TOKENS[toTokenUpper]
              if (!fromMeta) return { error: `Unknown token to sell: ${fromToken}` }
              if (!toMeta) return { error: `Unknown token to buy: ${toToken}` }

              const fromDecimals = fromMeta.decimals
              const toDecimals = toMeta.decimals

              // Resolve the raw sell amount (base units)
              let sellAmountRaw: string
              if (isUsdAmount) {
                // Convert USD -> token units using a LIVE price (no hardcoded fallback)
                const priceRes = await getPrice(fromTokenUpper, internalBaseUrl)
                if ('error' in priceRes) {
                  return {
                    error: `Cannot convert ${amount} to ${fromTokenUpper}: ${priceRes.error}`,
                  }
                }
                const tokenAmount = amountNum / priceRes.price
                sellAmountRaw = BigInt(Math.floor(tokenAmount * 10 ** fromDecimals)).toString()
              } else {
                sellAmountRaw = BigInt(Math.floor(amountNum * 10 ** fromDecimals)).toString()
              }

              const quoteResponse = await fetch(
                `${internalBaseUrl}/api/swap/quote?` +
                  new URLSearchParams({
                    sellToken: fromTokenUpper,
                    buyToken: toTokenUpper,
                    sellAmount: sellAmountRaw,
                  }).toString(),
              )
              const quote = await quoteResponse.json()
              console.log('[v0] Quote response:', JSON.stringify(quote).slice(0, 400))

              if (quote.error && !quote.buyAmount) {
                return {
                  error: `No route found from ${fromTokenUpper} to ${toTokenUpper}.`,
                  suggestion: 'Try a different pair or use the Trade tab directly.',
                }
              }

              const slippage = slippageTolerance ? Number.parseFloat(slippageTolerance) : 1
              const provider = quote.provider || 'dexscreener-estimate'
              const humanFromAmount = (Number(sellAmountRaw) / 10 ** fromDecimals).toFixed(6)
              const humanToAmount = quote.buyAmount
                ? (Number(quote.buyAmount) / 10 ** toDecimals).toFixed(6)
                : '?'

              return {
                isQuoteOnly: true,
                summary: `~${humanFromAmount} ${fromTokenUpper} → ~${humanToAmount} ${toTokenUpper}`,
                from: fromTokenUpper,
                to: toTokenUpper,
                amountIn: humanFromAmount,
                estimatedAmountOut: humanToAmount,
                provider,
                slippage,
                note: 'This is an ESTIMATE only. Execute the swap in the Trade tab with your connected wallet — the toad cannot sign transactions for you.',
              }
            } catch (error) {
              return {
                error: 'Could not fetch a trade quote',
                details: error instanceof Error ? error.message : 'Unknown error',
              }
            }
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
            console.log('[v0] getTransactionHistory for:', walletAddress, 'limit:', n)
            return await getAssetTransfers(walletAddress, n)
          },
        }),

        // Current Base gas + network condition
        getGasStatus: tool({
          description:
            "Get current Base network gas price in gwei, the network condition (very low/low/moderate/elevated), and an estimated cost for a typical swap in ETH and USD. Use before trades or when asked about gas.",
          inputSchema: z.object({}),
          execute: async () => {
            console.log('[v0] getGasStatus called')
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
            console.log('[v0] searchToken:', query)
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
              console.log('[v0] getPortfolioBreakdown for:', walletAddress)
              const response = await fetch(`${internalBaseUrl}/api/wallet/tokens?address=${walletAddress}`)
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

        // Prepare a swap (validate + quote + balance check) then hand off to Trade tab
        prepareSwap: tool({
          description:
            "Prepare a swap the user wants to DO: resolves the tokens, fetches a quote, and checks whether their wallet holds enough of the input token. This NEVER signs or sends — it returns confirmed parameters and instructs the user to execute in the Trade tab with their connected wallet. Use when the user clearly wants to perform a swap, not just price-check.",
          inputSchema: z.object({
            fromToken: z.string().describe('Token to sell, e.g. ETH, USDC, TOBY'),
            toToken: z.string().describe('Token to buy, e.g. TOBY, USDC, ETH'),
            amount: z
              .string()
              .describe('Amount to swap in token units (e.g. "0.1") or USD if prefixed with $ (e.g. "$50").'),
          }),
          execute: async ({ fromToken, toToken, amount }) => {
            try {
              const fromUpper = fromToken.toUpperCase().replace(/^\$/, '')
              const toUpper = toToken.toUpperCase().replace(/^\$/, '')
              const fromMeta = TOKENS[fromUpper]
              const toMeta = TOKENS[toUpper]
              if (!fromMeta) return { error: `Unknown token to sell: ${fromToken}` }
              if (!toMeta) return { error: `Unknown token to buy: ${toToken}` }

              const isUsd = amount.trim().startsWith('$')
              const amtNum = Number.parseFloat(amount.replace(/^\$/, ''))
              if (!Number.isFinite(amtNum) || amtNum <= 0) return { error: `Invalid amount "${amount}".` }

              // Resolve token-unit amount of the input token (live price for USD).
              let tokenAmount = amtNum
              if (isUsd) {
                const priceRes = await getPrice(fromUpper, internalBaseUrl)
                if ('error' in priceRes) return { error: `Cannot price ${fromUpper}: ${priceRes.error}` }
                tokenAmount = amtNum / priceRes.price
              }

              // Balance check against the user's actual holdings.
              let hasEnough: boolean | null = null
              let currentBalance: number | null = null
              try {
                const balRes = await fetch(`${internalBaseUrl}/api/wallet/tokens?address=${walletAddress}`)
                const balData = await balRes.json()
                const holding = (balData.tokens || []).find(
                  (t: any) => t.symbol?.toUpperCase() === fromUpper,
                )
                if (holding) {
                  currentBalance = Number.parseFloat(holding.balance)
                  hasEnough = currentBalance >= tokenAmount
                } else {
                  currentBalance = 0
                  hasEnough = false
                }
              } catch {
                /* balance check best-effort */
              }

              // Quote for the expected output.
              const sellAmountRaw = BigInt(Math.floor(tokenAmount * 10 ** fromMeta.decimals)).toString()
              const quoteRes = await fetch(
                `${internalBaseUrl}/api/swap/quote?` +
                  new URLSearchParams({ sellToken: fromUpper, buyToken: toUpper, sellAmount: sellAmountRaw }).toString(),
              )
              const quote = await quoteRes.json()
              const estOut =
                quote.buyAmount != null
                  ? (Number(quote.buyAmount) / 10 ** toMeta.decimals).toFixed(6)
                  : null

              return {
                action: 'prepareSwap',
                readyToExecute: hasEnough !== false,
                from: fromUpper,
                to: toUpper,
                amountIn: Number(tokenAmount.toFixed(6)),
                estimatedAmountOut: estOut,
                currentBalance,
                hasEnoughBalance: hasEnough,
                handoff: 'Open the Trade tab to execute this swap with your connected wallet.',
                note:
                  hasEnough === false
                    ? `Insufficient ${fromUpper}: you hold ${currentBalance ?? 0} but need ${tokenAmount.toFixed(6)}.`
                    : 'The toad has prepared the swap. It cannot sign for you — confirm and execute in the Trade tab.',
              }
            } catch (error) {
              return {
                error: 'Could not prepare the swap',
                details: error instanceof Error ? error.message : 'Unknown error',
              }
            }
          },
        }),
      },
      // AI SDK 6: multi-step tool loops are controlled by stopWhen, NOT maxSteps.
      // Without this, the model stops right after a tool call and never produces a
      // final text answer incorporating the tool result (chat appears to stall).
      stopWhen: stepCountIs(6),
      // Track every tool the agent invokes (fire-and-forget analytics).
      onStepFinish: (step) => {
        try {
          for (const call of step.toolCalls ?? []) {
            void track.agentToolCall(actorFid, walletAddress, call.toolName, {
              args: call.input ?? {},
            })
            // Mirror swap-intent tool calls into the swap category for clean funnels.
            if (call.toolName === 'getTradeQuote') {
              void track.swapQuote(actorFid, walletAddress, { source: 'agent', ...(call.input as object) })
            } else if (call.toolName === 'prepareSwap') {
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
    })
  } catch (error) {
    console.error('[v0] Toad agent error:', error)
    console.error('[v0] Error stack:', error instanceof Error ? error.stack : 'No stack')
    return NextResponse.json(
      {
        error: 'Failed to process request',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    )
  }
}
