/**
 * Token logo helpers shared by the wallet UI and the server-side resolver.
 *
 * The pinned map is an override for lore / ecosystem art we ship ourselves.
 * Every other token is resolved at request time from its contract address
 * (see lib/token-logo-resolve.ts and /api/wallet/logo).
 */

export const NATIVE_ETH_ADDRESS = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
export const WETH_ADDRESS = "0x4200000000000000000000000000000000000006"

/** Known-good local (or stable remote) art, keyed by lowercased contract. */
export const PINNED_LOGOS: Record<string, string> = {
  "0xb8d98a102b0079b69ffbc760c8d857a31653e56e": "/tokens/toby.png",
  "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f": "/tokens/taboshi-leaf.png",
  "0x6d96f18f00b815b2109a3766e79f6a7ad7785624": "/tokens/patience-triangle.png",
  "0x28736234cb2d7b305ce07157f6bc07daca08f3b7": "/tokens/bushid0toadz7.png",
  [NATIVE_ETH_ADDRESS]: "https://assets.coingecko.com/coins/images/279/small/ethereum.png",
  [WETH_ADDRESS]: "https://assets.coingecko.com/coins/images/2518/small/weth.png",
}

export const LOGO_SOURCES = [
  "pinned",
  "alchemy",
  "zora",
  "geckoterminal",
  "dexscreener",
  "trustwallet",
  "1inch",
  "coinbase",
] as const

export type LogoSource = (typeof LOGO_SOURCES)[number]
export type LogoHit = { source: LogoSource; url: string }
export type LogoMiss = { source: "miss"; url: null }
export type LogoResult = LogoHit | LogoMiss

export const LOGO_HIT_TTL_MS = 6 * 60 * 60 * 1000
export const LOGO_MISS_TTL_MS = 15 * 60 * 1000
export const PINATA_IPFS_GATEWAY = "https://gateway.pinata.cloud/ipfs/"

const logoCache = new Map<string, { at: number; result: LogoResult }>()

export function normalizeTokenAddress(address: string): string {
  return address.trim().toLowerCase()
}

export function isTokenAddress(address: string | null | undefined): boolean {
  return !!address && /^0x[0-9a-f]{40}$/.test(address.trim().toLowerCase())
}

export function pinnedLogo(address: string): string | null {
  if (!isTokenAddress(address)) return null
  return PINNED_LOGOS[normalizeTokenAddress(address)] ?? null
}

/** Same-origin href the wallet list should use. Pinned local files skip the proxy. */
export function publicLogoUrl(address: string): string {
  const pin = pinnedLogo(address)
  if (pin && pin.startsWith("/")) return pin
  return `/api/wallet/logo?address=${normalizeTokenAddress(address)}`
}

export function rewriteIpfs(uri: string, gateway = PINATA_IPFS_GATEWAY): string | null {
  if (typeof uri !== "string") return null
  const raw = uri.trim()
  if (!raw) return null
  const gw = gateway.endsWith("/") ? gateway : `${gateway}/`
  if (raw.startsWith("ipfs://")) {
    let rest = raw.slice("ipfs://".length)
    if (rest.startsWith("ipfs/")) rest = rest.slice(5)
    rest = rest.replace(/^\/+/, "")
    return rest ? `${gw}${rest}` : null
  }
  const ipfsPath = raw.match(/\/ipfs\/(.+)$/i)
  if (ipfsPath && !/^https?:\/\//i.test(raw)) {
    return `${gw}${ipfsPath[1]}`
  }
  if (/^https?:\/\//i.test(raw)) return raw
  // Bare CIDs sometimes show up in metadata.
  if (/^baf[a-z0-9]{20,}$/i.test(raw) || /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(raw)) return `${gw}${raw}`
  return null
}

export function parseMetadataImage(meta: unknown): string | null {
  if (!meta || typeof meta !== "object") return null
  const o = meta as Record<string, unknown>
  const content = o.content && typeof o.content === "object" ? (o.content as Record<string, unknown>) : null
  const candidates: unknown[] = [
    o.image,
    o.image_url,
    o.imageUrl,
    o.logo,
    o.logoURI,
    o.logoUri,
    content?.uri,
    content?.image,
  ]
  for (const cand of candidates) {
    if (typeof cand === "string" && cand.trim()) return cand.trim()
    if (Array.isArray(cand) && typeof cand[0] === "string" && cand[0].trim()) return cand[0].trim()
    if (cand && typeof cand === "object" && typeof (cand as { src?: unknown }).src === "string") {
      const src = (cand as { src: string }).src.trim()
      if (src) return src
    }
  }
  return null
}

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|::1|\[::1\])/i

export function hostIsBlocked(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, "")
  if (!h) return true
  if (h === "localhost" || h.endsWith(".local") || h === "::1" || h === "0.0.0.0") return true
  if (PRIVATE_HOST.test(h)) return true
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true
  return false
}

/** Hosts we are willing to fetch image bytes from in the same-origin proxy. */
const ALLOWED_HOSTS = new Set([
  "gateway.pinata.cloud",
  "ipfs.io",
  "dweb.link",
  "w3s.link",
  "cloudflare-ipfs.com",
  "assets.geckoterminal.com",
  "cdn.dexscreener.com",
  "dd.dexscreener.com",
  "raw.githubusercontent.com",
  "assets-cdn.trustwallet.com",
  "tokens.1inch.io",
  "tokens-data.1inch.io",
  "assets.coingecko.com",
  "coin-images.coingecko.com",
  "static.alchemyapi.io",
  "nft-cdn.alchemy.com",
  "tokens.uniswap.org",
  "metadata.uniswap.org",
  "www.dextools.io",
  "raw.seadn.io",
  "i.seadn.io",
])

const ALLOWED_SUFFIXES = [
  ".mypinata.cloud",
  ".ipfs.dweb.link",
  ".ipfs.w3s.link",
  ".ipfs.nftstorage.link",
  ".coingecko.com",
  ".uniswap.org",
]

export function isAllowedLogoHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/\.$/, "")
  if (!h || hostIsBlocked(h)) return false
  if (ALLOWED_HOSTS.has(h)) return true
  return ALLOWED_SUFFIXES.some((s) => h.endsWith(s))
}

export function isSafeLogoUrl(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false
  if (parsed.username || parsed.password) return false
  // Never fetch (or proxy) a URL that could embed an API key.
  if (/[?&](apikey|api_key|api-key)=/i.test(parsed.search) || /\/v2\/[A-Za-z0-9_-]{16,}/.test(parsed.pathname)) {
    return false
  }
  if (/\.g\.alchemy\.com$/i.test(parsed.hostname) || parsed.hostname === "base-mainnet.g.alchemy.com") {
    return false
  }
  return isAllowedLogoHost(parsed.hostname)
}

export function logoCacheGet(address: string, now = Date.now()): LogoResult | null {
  const row = logoCache.get(normalizeTokenAddress(address))
  if (!row) return null
  const ttl = row.result.source === "miss" ? LOGO_MISS_TTL_MS : LOGO_HIT_TTL_MS
  if (now - row.at > ttl) {
    logoCache.delete(normalizeTokenAddress(address))
    return null
  }
  return row.result
}

export function logoCacheSet(address: string, result: LogoResult, now = Date.now()): void {
  logoCache.set(normalizeTokenAddress(address), { at: now, result })
}

export function logoCacheClear(): void {
  logoCache.clear()
}

export function letterFallback(symbol: string, isNative = false): string {
  if (isNative) return "Ξ"
  const cleaned = symbol.replace(/[^A-Za-z0-9]/g, "").toUpperCase()
  return cleaned.slice(0, 2) || "?"
}
