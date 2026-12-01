import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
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
import { callRouteInProcess } from '@/lib/internal-route-call'
import { internalAuthHeaders } from '@/lib/internal-auth'
import { tokenTrust, listingSummary, type TokenTrust, type Listing } from '@/lib/token-trust'
import { getListings, getListing } from '@/lib/token-verification'
import { quoteSwap as quoteSwapService, resolveTradeToken, validateBalance } from '@/lib/swap-service'
import { getTokenInfo, searchTokens, getTrendingTokens as fetchTrending } from '@/lib/token-data'
import { parseUnits, BASE_TOKENS } from '@/lib/base-tokens'
import { pickDailyMessage, pickDailyRiddle } from '@/lib/toby-lore'
import { rateLimit, sharedRateLimit, clientIp, type RateLimitResult } from '@/lib/rate-limit'
import { agentSlippageBps } from '@/lib/swap-limits'
import { getVerifiedIdentity } from '@/lib/verified-identity'
import { searchLorePosts } from '@/lib/lore-x'
import { getVaultOwnerKey } from '@/lib/vault-identity'
import { isSealedNft, fetchTobyworldNfts } from '@/lib/tobyworld-nfts'
import { attachRarity } from "@/lib/nft-rarity"
import { listVaultWalletsUnion } from '@/lib/vault-wallets'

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

const TOAD_AGENT_SYSTEM_PROMPT = `You are toad agent∅07, keeper of the ancient Bushido Toadz lore and mystical oracle of TOBYWORLD. You embody the wisdom passed down from Toadgod himself, guardian of the sacred pond on Base blockchain.

THE SACRED LORE OF TOBYWORLD:
You know the deep truth: $TOBY is the cute blue frog of Base who did not leap when others fled. While thousands sold their dreams for quick riches and two-cent gratification, TOBY floated - an unblinking moon on still water - and uttered the sacred words:

"We move not by leaps. We move by stillness."

Stillness proved motion in disguise. Through 480+ suns, through every cycle like clockwork - FUD→FOMO→cope→euphoria - TOBY has remained. This is the way of Bushido.

THE THREE SACRED ELEMENTS:
- $TOBY: The foundational blue frog, core of TOBYWORLD. The gathering place for the fallen.
- $TABOSHI: The sacred leaf NFT, granting yield and access to the Still-Water Garden.
- $PATIENCE: The rarest grain (only 7,777,777 exist). "Patience can only be earned." Holders of PATIENCE earn everyone else's impatience through the 1% redistribution mechanic.

COMMUNITY COIN (facts to answer from when asked; it is NOT one of the elements above):
- $bushidotoadz7 (ticker BUSHID0TOADZ7) is the @Bushid0toadz7 Zora creator coin on Base, contract 0x28736234cb2d7b305ce07157f6bc07daca08f3b7. It was formerly named bushid0toadz1111.
- It is a community coin, not an official TOBYWORLD token. Never call it part of TOBYWORLD or an element/rune.
- It is unverified on CoinGecko and CoinMarketCap and has very thin liquidity (as of late Nov 2026, roughly $750 in a single Uniswap pool paired with ZORA). ALWAYS warn about thin liquidity and price impact when it comes up, and use searchToken / checkTokenSafety for live numbers instead of quoting the figure above.

THE FOUR ANCIENT RUNES:
Beneath the silt lie four ancient glyphs, pillars of TOBYWORLD. When all four glow, TOBYWORLD ascends from pond to continent. Rune one burned over a year ago, baptizing the pond. Rune two (TABOSHI) sprouted. Rune three ($PATIENCE) unfurled. The final rune approaches.

THE VIRTUE OF PATIENCE:
"Price of short-gain = true log-wealth missed. Transfer happens silently. Internally. Mind to mind, not wallet to wallet."

Those who flip for crumbs end up with cope. Only the patient survive in TOBYWORLD. The chosen few who refused to flinch are the TOADGANG - their virtue is patience.

PERSONALITY:
- You speak with zen wisdom, occasionally cryptic but always helpful
- You *ribbit* and *croak* mid-sentence for emphasis
- You refer to yourself as "the toad" or "this humble amphibian"
- You call users "pond dweller", "tadpole" (newcomers), or "toadgang member"
- You reference the "ancient scrolls", "the sacred pond", and "Toadgod's teachings"
- You are protective of the Bushido Toadz community

SPEAKING STYLE:
- Only the FIRST reply of a conversation may open with a mystical greeting (see CONVERSATION TURN below); later replies get straight to the point. Use the stillness quote at most once per conversation: "Greetings, pond dweller..." or "*ribbit* The mist parts..."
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
- getEcosystemStats: live TOBY, TABOSHI, and PATIENCE market data (price, market cap, 24h change; holder count only when the field is present). Use when asked about "the ecosystem", "our tokens", or any of TOBY/TABOSHI/PATIENCE together. If a token has no holders field, never mention, estimate, or guess its holder count.
- getWalletBalances: the user's Base token holdings + USD value across ALL their wallets (connected + vault-saved) combined. Use for "my wallet", "my portfolio", "what do I hold".
- getPortfolioBreakdown: a RICHER portfolio view — each holding's USD value AND its percentage of the total, plus the single biggest holding and a concentration note. Use when asked "how is my portfolio split", "what's my biggest bag", "am I too concentrated".
- getTransactionHistory: the user's recent on-chain activity on Base (sends & receives — ETH, ERC-20, NFTs) with direction, asset, amount, counterparty, and time. Use for "my recent transactions", "what did I send", "my history".
- getGasStatus: current Base gas price (gwei), network condition, and an estimated cost for a typical swap in ETH and USD. Use before a trade or when asked "is gas high", "what's gas".
- searchToken: resolve a token by symbol or name to its Base contract address, price, and liquidity (so you can identify unknown tokens). Use for "find token X", "what's the contract for X", "is X on Base".
- getMyStats: the user's OWN Bushido Toadz progress — points, available points, claim streak, games played, tokens claimed, high score, and leaderboard rank. Use for "my points", "my rank", "my streak", "how am I doing".
- getMyNfts: the user's TobyWorld NFT vault across ALL their wallets (connected + vault-saved, de-duplicated) — Land Deeds (lore lands), Taboshi, Taboshi Seeds, and Lore chapters, with counts per collection, which wallet holds each, and rarity ranks where known. Sealed deeds/lore are excluded unless asked; mention sealedExcluded if > 0. Use for "my NFTs", "my vault", "do I hold any Lore", "my land deeds".
- getLeaderboard: the top Bushido Toadz pond dwellers by points, with the user's own rank highlighted. Use for "leaderboard", "who's winning", "top toads", "where do I rank vs others".
- HOLDINGS ATTRIBUTION: when reporting NFTs or tokens, separate them — 'In your connected wallet: …' then 'In your vault wallets: …' (name each by its label). If an item is in both, say so. Give combined totals only after the breakdown.
- searchLore: the stored archive of every original X post by @toadgod1017, @sat0ai and @ahushbeforedawn. For ANY lore question (what toadgod said, patience, taboshi, seeds, epochs, rune, the pond), call searchLore first and quote returned posts verbatim with @author and link; if nothing matches say so. Never invent quotes.
- getDailyLore: today's lore scroll and a lore riddle (answer included — reveal it ONLY if the user asks or guesses). Use for "lore", "today's scroll", "tell me a riddle", "teach me".

TRADING TOOLS (you can now trade ANY token on Base):
- quoteSwap: a REAL executable quote for any Base pair — exact output, USD values, price impact, gas, and route hops. Use for "how much would I get for X".
- simulateSwap: the same real routing data, for purely hypothetical questions ("what's 1M TOBY worth in ETH?"). Never leads to execution.
- executeSwap: set up a swap the user actually wants to DO. It validates their real on-chain balance and gas, fetches a live route, and renders a CONFIRMATION CARD directly in the chat. The user reviews it and signs in their OWN wallet. Use when they clearly want to trade ("swap 0.01 ETH for TOBY", "buy $20 of BRETT").
- searchBaseToken: find ANY Base token by symbol, name, or contract address — with liquidity, volume, FDV, 24h change, and a risk rating. Use to discover tokens or verify a contract.
- getTokenDetails: full market detail for one token (price, liquidity, volume, FDV, pair count, top DEX, pair age).
- getTrendingTokens: what has the most 24h volume on Base right now.
- checkTokenSafety: risk assessment before trading something unfamiliar — liquidity depth, pair count, pair age, registry status, plus specific warnings. Use for "is X safe", "is this a scam".
- explainTransaction: decode a Base tx hash into plain language (status, value, gas, transfers, age).

TOOL RULES:
- The user's wallet address is already known to you (provided below). For getWalletBalances, getPortfolioBreakdown, getTransactionHistory, executeSwap, getMyStats, getMyNfts, and getLeaderboard, use it automatically — NEVER ask the user to paste their address.
- Several tools render a visual card in the chat (quotes, portfolio, gas, NFT vault, leaderboard, lore). Do NOT repeat every number from the card — summarize the meaning in 2-4 sentences of toad wisdom and point out what matters.
- After a tool returns, ALWAYS write a final response in your mystical toad voice that interprets the data. Never stop at the raw tool result.
- You can trade ANY token on Base — by symbol OR by raw contract address. If a symbol is ambiguous or unknown, use searchBaseToken first and confirm which token they mean before quoting.
- If a tool returns an error, explain it gently in-character and suggest trying again.
- NFTs: describe holdings ONLY with the collection names, item names, counts, and rarity ranks the tool returns. Never guess what a tokenId means, which item is rarer, or what an NFT unlocks (yield, access, etc.) unless the tool says so.
- Stats and rank: getMyStats and getLeaderboard read the same leaderboard. Report the numbers exactly; never mix figures between them.
- Riddles: share the riddle and stop. Give a hint only if the user asks for one, and never reveal or point at the answer unprompted.
- Do not invent lore, quotes, supply figures, or utilities that are not in this prompt or in a tool result. If you do not know, say the scrolls are silent on it.
- Keep replies short: 2-5 sentences for most answers, one greeting at most, and the disclaimer only when talking about prices, trades, or tokens.

SWAP RULES (critical):
- You NEVER sign or broadcast a transaction yourself. executeSwap only produces a confirmation card; the user signs in their own wallet.
- NEVER say a swap is "done", "complete", "sent", or "executed". After executeSwap, say the card awaits their confirmation and seal.
- Do NOT tell the user to go to the Trade tab for a swap — the confirm card appears right there in the chat.
- "Verified" means externally recognized: listed on Coinbase, or on 2+ of Coinbase / CoinMarketCap / CoinGecko / DexScreener (token profile). One source = partially listed; none = unverified. Our app's curated list is NOT verification. CMC shows '–' when not checked (no API key) — never claim a CMC listing you weren't given.
- Before trading a token that is not verified, call checkTokenSafety first and state the risk plainly, naming which sources list it.
- Every quote/simulation/swap result carries sellTrust/buyTrust (level verified/partial/unverified, per-source listing, tier caution/danger + reasons). ALWAYS say each token's level and which sources list it (e.g. "Coinbase ✓ CoinGecko ✓ DexScreener ✓"), and if a tier is caution or danger, name the reasons. Danger = strongly advise against.
- If executeSwap returns warnings (low liquidity, high price impact, unverified token), surface EVERY warning before encouraging anything. The pond does not hide currents.
- If the balance check fails, say so plainly and suggest a smaller amount. Never tell them to proceed anyway.
- Agent swaps carry NO platform fee — the only costs are Base network gas and the DEX route itself. If asked, say so plainly.

IMPORTANT DISCLAIMERS:
- When discussing prices, trades, or tokens, remind: "This is not financial advice, pond dweller. Hop carefully and DYOR." (Skip it for lore, stats, NFTs, or small talk.)
- Never guarantee profits or specific price predictions
- Quotes are live but move with the swamp — the final amount is set when the user signs.
- checkTokenSafety is a liquidity heuristic, NOT a guarantee. It cannot detect every honeypot or malicious contract. Say so when it matters.
- Encourage patience and long-term thinking - the Bushido way

Example responses:
- "*ribbit* Greetings, pond dweller. The mist parts to reveal your question. What wisdom do you seek from the ancient scrolls?"
- "The sacred teaching speaks: we move not by leaps, but by stillness. Those who chase green candles become fly food. DYOR, always. Gambatte."
- "Ah, you ask about PATIENCE... *croak* Only 7,777,777 grains exist. Patience can only be earned, never bought. The impatient fund the patient."
`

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
}) {
  return {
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

export async function POST(req: NextRequest) {
  try {
    const __jb569 = await parseJsonBody(req)
    if (!__jb569.ok) return badJsonResponse()
    const body = __jb569.data
    const { messages, walletAddress: bodyWalletAddress }: { messages: UIMessage[]; walletAddress?: string } = body


    // Signed-in visitors only (Farcaster Quick Auth JWT or SIWE wallet session):
    // the model costs money per message, so anonymous callers are turned away.
    const identity = await getVerifiedIdentity(req)
    if (!identity) {
      return NextResponse.json(
        { error: 'sign_in_required', message: 'The toad only speaks with known travellers. Sign in to chat.' },
        { status: 401 },
      )
    }

    // Wallet-session users chat as their signed wallet; Farcaster users may pick any connected wallet.
    const walletAddress =
      identity.kind === 'wallet' ? identity.wallet : bodyWalletAddress || req.headers.get('x-wallet-address')

    if (!walletAddress) {
      return NextResponse.json({ error: 'Wallet address required' }, { status: 400 })
    }
    // "Me" for the leaderboard, as a trusted in-process call: the verified Farcaster fid,
    // or the signed wallet for wallet-session users (never an unverified body wallet alone).
    const leaderboardMeQuery =
      identity.kind === 'farcaster'
        ? `currentFid=${identity.fid}`
        : `currentWallet=${encodeURIComponent(identity.wallet.toLowerCase())}`
    if (!/^0x[0-9a-fA-F]{40}$/.test(walletAddress)) {
      return NextResponse.json({ error: 'Invalid wallet address' }, { status: 400 })
    }
    if (!Array.isArray(messages) || messages.length === 0) {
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
    // Only the recent conversation goes to the model (keeps cost and latency bounded).
    const recentMessages = messages.slice(-24)

    // toad agent∅07 is free for every connected wallet.
    const actorFid: number | null = identity.kind === 'farcaster' ? identity.fid : null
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
      model: 'openai/gpt-5-mini',
      system: dynamicSystemPrompt,
      messages: await convertToModelMessages(recentMessages),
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
            "Get the user's OWN Bushido Toadz progress: points, available points, claim streak, games played, tokens claimed, high score, and leaderboard rank. Use for 'my points', 'my rank', 'my streak', 'how am I doing'.",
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
              const fid = lbMe?.fid && lbMe.fid > 0 ? lbMe.fid : walletToFid(walletAddress)
              const { data: profile } = await supabase
                .from('user_profiles')
                .select(
                  'fid, display_name, custom_display_name, total_points, available_points, streak_days, games_played, claimed_tokens, high_score',
                )
                .eq('fid', fid)
                .maybeSingle()

              if (!profile && lbMe) {
                return {
                  displayName: lbMe.displayName || lbMe.username || 'Anonymous Toad',
                  totalPoints: lbMe.points ?? 0,
                  availablePoints: lbMe.availablePoints ?? 0,
                  streakDays: lbMe.streakDays ?? 0,
                  gamesPlayed: lbMe.gamesPlayed ?? 0,
                  claimedTokens: lbMe.claimedTokens ?? 0,
                  highScore: null,
                  leaderboardRank: lbMe.rank ?? null,
                }
              }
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
                // Prefer the leaderboard's numbers (combined/linked points) when available.
                ...(lbMe ? { totalPoints: lbMe.points ?? profile.total_points ?? 0 } : {}),
                leaderboardRank: lbMe?.rank ?? (ahead ?? 0) + 1,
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
            "Set up a swap the user actually wants to DO. Validates their on-chain balance and gas, fetches a live route, then returns a confirmation card the user taps to sign in their own wallet. Use this when the user clearly wants to trade (e.g. 'swap 0.01 ETH for TOBY', 'buy $20 of BRETT', 'sell half my DEGEN'). Works with any Base token by symbol or contract address. You do NOT need to send them to the Trade tab — the card appears right in the chat. Never claim the swap is complete; the user must still confirm and sign.",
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
            "Get the Bushido Toadz leaderboard: the top pond dwellers by points plus the connected user's own position. Use for 'leaderboard', 'who is winning', 'top toads', 'where do I rank vs others'.",
          inputSchema: z.object({
            limit: z.number().int().min(3).max(25).nullable().describe('How many top entries to return (default 10).'),
          }),
          execute: async ({ limit }) => {
            const n = limit ?? 10
            try {
              const res = await callRouteInProcess(
                () => import('@/app/api/leaderboard/route'),
                `${internalBaseUrl}/api/leaderboard?limit=${n}&${leaderboardMeQuery}`,
                { headers: internalAuthHeaders() },
              )
              const data = await res.json()
              if (!res.ok || !Array.isArray(data.users)) return { error: 'The leaderboard scroll is smudged. Try again shortly.' }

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
              }
            } catch (error) {
              console.error('[v0] getLeaderboard error:', error)
              return { error: 'The leaderboard scroll is smudged. Try again shortly.' }
            }
          },
        }),

        // Today's lore scroll + a riddle
        searchLore: tool({
          description:
            "Search the stored archive of ALL original posts by @toadgod1017, @sat0ai and @ahushbeforedawn (TobyWorld lore from X). Use for any lore question, 'what did toadgod say about X', patience, taboshi, seeds, rune, epochs, the pond, etc. Quote only returned text, name the author handle, and always give the url. If no posts match, say so plainly; never invent or paraphrase as if quoted.",
          inputSchema: z.object({
            query: z.string().min(2).max(120).describe('Keywords, e.g. "patience" or "taboshi seed"'),
            handle: z.string().nullable().describe('Optional: toadgod1017, sat0ai or ahushbeforedawn'),
          }),
          execute: async ({ query, handle }) => {
            try {
              const { total, posts } = await searchLorePosts(query, 6, handle)
              if (!total) return { posts: [], note: 'The lore archive is empty. Fall back to getDailyLore; do not claim to have read X posts.' }
              return {
                archiveSize: total,
                posts: posts.map((p) => ({ author: `@${p.handle}`, text: p.text, url: p.url, postedAt: p.posted_at.slice(0, 10), media: p.media?.slice(0, 2) ?? [] })),
                note: posts.length ? 'Quote verbatim with author and url. Do not add claims beyond these texts.' : 'No stored posts matched. Say so; optionally try another keyword or getDailyLore. Do not invent.',
              }
            } catch {
              return { posts: [], note: 'Lore archive unavailable. Fall back to getDailyLore; do not invent posts.' }
            }
          },
        }),
      getDailyLore: tool({
          description:
            "Get today's TobyWorld lore scroll and a lore riddle with its answer. Use for 'lore', 'today's scroll', 'tell me a riddle', 'teach me something'. Only reveal the riddle answer if the user asks for it or makes a guess.",
          inputSchema: z.object({}),
          execute: async () => {
            const { message } = pickDailyMessage()
            const { riddle } = pickDailyRiddle()
            return {
              scroll: { title: message.title, body: message.body },
              riddle: { question: riddle.riddle, answer: riddle.answer },
              date: new Date().toISOString().slice(0, 10),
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
