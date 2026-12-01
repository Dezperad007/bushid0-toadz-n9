/**
 * Spot USD prices for price-impact math when the router has no USD marking
 * (thin pools such as Zora creator coins). DexScreener first (deepest Base
 * pair), CoinGecko as a fallback. Server-only; cached 60s; never throws.
 */
import { NATIVE_ETH, WETH_ADDRESS } from './base-tokens'

const TTL = 60_000
const cache = new Map<string, { at: number; v: number | null }>()

async function fetchJson(url: string, ms = 2500): Promise<any | null> {
  try {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(ms) })
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

async function dexScreenerUsd(address: string): Promise<number | null> {
  const pairs: any[] | null = await fetchJson(`https://api.dexscreener.com/tokens/v1/base/${address}`)
  const best = (pairs ?? [])
    .filter((p) => String(p?.baseToken?.address).toLowerCase() === address.toLowerCase() && Number(p?.priceUsd) > 0)
    .sort((a, b) => (b?.liquidity?.usd ?? 0) - (a?.liquidity?.usd ?? 0))[0]
  return best ? Number(best.priceUsd) : null
}

async function coinGeckoUsd(address: string): Promise<number | null> {
  if (address.toLowerCase() === WETH_ADDRESS.toLowerCase()) {
    const d = await fetchJson('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd')
    const v = Number(d?.ethereum?.usd)
    return v > 0 ? v : null
  }
  const a = address.toLowerCase()
  const d = await fetchJson(`https://api.coingecko.com/api/v3/simple/token_price/base?contract_addresses=${a}&vs_currencies=usd`)
  const v = Number(d?.[a]?.usd)
  return v > 0 ? v : null
}

/** USD price of one whole token, or null when no source has one. Native ETH is priced as WETH. */
export async function spotUsd(address: string): Promise<number | null> {
  const a = (address.toLowerCase() === NATIVE_ETH.toLowerCase() ? WETH_ADDRESS : address).toLowerCase()
  const hit = cache.get(a)
  if (hit && Date.now() - hit.at < TTL) return hit.v
  const v = (await dexScreenerUsd(a)) ?? (await coinGeckoUsd(a))
  cache.set(a, { at: Date.now(), v })
  return v
}

export { impactFromLegs } from './swap-limits'
