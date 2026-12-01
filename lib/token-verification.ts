/**
 * External listing checks for Base tokens ("is this token recognized outside our app?").
 * Server-only. Sources:
 *   - Coinbase: public Exchange API /currencies, matched by Base contract address (no key).
 *   - CoinGecko: public Base token list tokens.coingecko.com/base/all.json (no key).
 *   - CoinMarketCap: only when CMC_API_KEY is set (v2 cryptocurrency/info?address=); otherwise null = not checked.
 *   - DexScreener: token has a profile/info block (image, socials, websites) on /tokens/v1/base. Boosts are ignored.
 * Results are cached in-memory per instance + Next data cache for the big lists.
 */
import { NATIVE_ETH } from './base-tokens'
import type { Listing } from './token-trust'

const LIST_TTL = 6 * 60 * 60 * 1000
const TOKEN_TTL = 60 * 60 * 1000
const WETH = '0x4200000000000000000000000000000000000006'
// Coinbase lists Base support for these but leaves contract_address blank.
const CB_BLANK_BASE: Record<string, string> = {
  USDC: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
}

let cbCache: { at: number; set: Set<string> } | null = null
let cgCache: { at: number; set: Set<string> } | null = null
const dexCache = new Map<string, { at: number; v: boolean }>()
const cmcCache = new Map<string, { at: number; v: boolean }>()

async function coinbaseSet(): Promise<Set<string> | null> {
  if (cbCache && Date.now() - cbCache.at < LIST_TTL) return cbCache.set
  try {
    const r = await fetch('https://api.exchange.coinbase.com/currencies', {
      headers: { 'User-Agent': 'bushid0-app' },
      next: { revalidate: 21600 },
    } as RequestInit)
    if (!r.ok) return cbCache?.set ?? null
    const d: any[] = await r.json()
    const set = new Set<string>()
    for (const c of d) {
      for (const n of c?.supported_networks ?? []) {
        if (n?.id !== 'base') continue
        if (typeof n.contract_address === 'string' && n.contract_address.startsWith('0x')) {
          set.add(n.contract_address.toLowerCase())
        } else if (CB_BLANK_BASE[c?.id]) {
          set.add(CB_BLANK_BASE[c.id])
        }
      }
    }
    set.add(NATIVE_ETH.toLowerCase())
    set.add(WETH) // ETH trades on Coinbase; WETH is its canonical Base wrapper
    cbCache = { at: Date.now(), set }
    return set
  } catch {
    return cbCache?.set ?? null
  }
}

async function coingeckoSet(): Promise<Set<string> | null> {
  if (cgCache && Date.now() - cgCache.at < LIST_TTL) return cgCache.set
  try {
    const r = await fetch('https://tokens.coingecko.com/base/all.json', { next: { revalidate: 21600 } } as RequestInit)
    if (!r.ok) return cgCache?.set ?? null
    const d = await r.json()
    const set = new Set<string>((d?.tokens ?? []).map((t: any) => String(t.address).toLowerCase()))
    set.add(NATIVE_ETH.toLowerCase())
    cgCache = { at: Date.now(), set }
    return set
  } catch {
    return cgCache?.set ?? null
  }
}

async function dexProfiles(addrs: string[]): Promise<Map<string, boolean | null>> {
  const out = new Map<string, boolean | null>()
  const todo: string[] = []
  for (const a of addrs) {
    const c = dexCache.get(a)
    if (c && Date.now() - c.at < TOKEN_TTL) out.set(a, c.v)
    else if (a === NATIVE_ETH.toLowerCase()) out.set(a, true)
    else todo.push(a)
  }
  for (let i = 0; i < todo.length; i += 30) {
    const batch = todo.slice(i, i + 30)
    try {
      const r = await fetch(`https://api.dexscreener.com/tokens/v1/base/${batch.join(',')}`, { cache: 'no-store' })
      if (!r.ok) throw new Error(String(r.status))
      const pairs: any[] = await r.json()
      const has = new Set<string>()
      for (const p of pairs ?? []) {
        const info = p?.info
        const profiled = !!info && (!!info.imageUrl || (info.socials?.length ?? 0) > 0 || (info.websites?.length ?? 0) > 0)
        if (profiled) has.add(String(p?.baseToken?.address).toLowerCase())
      }
      for (const a of batch) {
        out.set(a, has.has(a))
        dexCache.set(a, { at: Date.now(), v: has.has(a) })
      }
    } catch {
      for (const a of batch) out.set(a, null)
    }
  }
  return out
}

async function cmcListed(addr: string): Promise<boolean | null> {
  const key = process.env.CMC_API_KEY || process.env.COINMARKETCAP_API_KEY
  if (!key) return null
  const c = cmcCache.get(addr)
  if (c && Date.now() - c.at < LIST_TTL) return c.v
  try {
    const r = await fetch(`https://pro-api.coinmarketcap.com/v2/cryptocurrency/info?address=${addr}`, {
      headers: { 'X-CMC_PRO_API_KEY': key },
      cache: 'no-store',
    })
    // A 400 means CMC could not map/accept this address (or the key's plan lacks the
    // lookup) -- NOT that the token is unlisted. TOBY is on CMC yet came back 400,
    // so treat it as "not checked" (null), never as a false ✗. Not cached.
    if (!r.ok) return null
    const d = await r.json()
    const v = !!d?.data && Object.keys(d.data).length > 0
    cmcCache.set(addr, { at: Date.now(), v })
    return v
  } catch {
    return null
  }
}

export function cmcConfigured() {
  return !!(process.env.CMC_API_KEY || process.env.COINMARKETCAP_API_KEY)
}

export async function getListings(addresses: string[]): Promise<Record<string, Listing>> {
  const addrs = Array.from(new Set(addresses.filter((a) => /^0x[0-9a-fA-F]{40}$/.test(a)).map((a) => a.toLowerCase()))).slice(0, 100)
  if (addrs.length === 0) return {}
  const [cb, cg, dex] = await Promise.all([coinbaseSet(), coingeckoSet(), dexProfiles(addrs)])
  const cmc = cmcConfigured() ? await Promise.all(addrs.slice(0, 20).map(cmcListed)) : []
  const out: Record<string, Listing> = {}
  addrs.forEach((a, i) => {
    out[a] = {
      coinbase: cb ? cb.has(a) : null,
      coingecko: cg ? cg.has(a) : null,
      cmc: cmc[i] ?? null,
      dexscreener: dex.get(a) ?? null,
    }
  })
  return out
}

export async function getListing(address: string): Promise<Listing | undefined> {
  return (await getListings([address]))[address.toLowerCase()]
}
