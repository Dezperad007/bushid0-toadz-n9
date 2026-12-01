/**
 * Server-side token logo resolver. Contract-address based and fully generic:
 * every token in any wallet runs the same fallback chain. Results (hits and
 * misses) are cached in-process. Never log RPC or API URLs — they may contain
 * secrets.
 */
import { decodeFunctionResult, encodeFunctionData, getAddress } from "viem"
import {
  type LogoResult,
  type LogoSource,
  NATIVE_ETH_ADDRESS,
  PINATA_IPFS_GATEWAY,
  isSafeLogoUrl,
  isTokenAddress,
  logoCacheGet,
  logoCacheSet,
  normalizeTokenAddress,
  parseMetadataImage,
  pinnedLogo,
  rewriteIpfs,
} from "@/lib/token-logos"

const FETCH_MS = 4_500
const UA = "BushidoToadz/1.0"
const contractUriAbi = [
  {
    type: "function",
    name: "contractURI",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "string" }],
  },
] as const

const RPC_ENDPOINTS = [
  process.env.BASE_RPC_URL,
  process.env.BASE_RPC_URL_2,
  "https://mainnet.base.org",
  "https://base.drpc.org",
].filter((u): u is string => !!u)

type TokenListCache = { at: number; logos: Map<string, string> }
let inchList: TokenListCache | null = null
let coinbaseList: TokenListCache | null = null
const LIST_TTL_MS = 6 * 60 * 60 * 1000

function alchemyRpcUrl(): string | null {
  const key = process.env.ALCHEMY_API_KEY
  if (!key) return null
  return `https://base-mainnet.g.alchemy.com/v2/${key}`
}

async function fetchOk(url: string, init: RequestInit = {}): Promise<Response | null> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "User-Agent": UA, Accept: "application/json,image/*,*/*;q=0.8", ...(init.headers || {}) },
      signal: init.signal ?? AbortSignal.timeout(FETCH_MS),
      redirect: "follow",
    })
    return res
  } catch {
    return null
  }
}

function looksLikeImage(bytes: Uint8Array, contentType: string | null): boolean {
  if (contentType && /^image\//i.test(contentType)) return true
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return true
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return true // WEBP/RIFF
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 64)).trimStart()
  if (head.startsWith("<svg") || head.startsWith("<?xml")) return true
  return !!(contentType && /octet-stream/i.test(contentType) && bytes.length > 32)
}

async function probeImageUrl(url: string): Promise<boolean> {
  if (!isSafeLogoUrl(url)) return false
  const head = await fetchOk(url, { method: "HEAD" })
  if (head) {
    const ct = head.headers.get("content-type")
    if ((head.ok || head.status === 206) && looksLikeImage(new Uint8Array(), ct)) {
      if (ct && /^image\//i.test(ct)) return true
    }
    if (head.ok && ct && /octet-stream/i.test(ct)) {
      // confirm magic bytes
    } else if (head.status !== 405 && head.status !== 501 && head.ok === false && head.status !== 200 && head.status !== 206) {
      if (head.status === 404 || head.status === 410) return false
    }
  }
  const get = await fetchOk(url, { method: "GET", headers: { Range: "bytes=0-64", "User-Agent": UA } })
  if (!get || (!get.ok && get.status !== 206)) return false
  const buf = new Uint8Array(await get.arrayBuffer())
  return looksLikeImage(buf, get.headers.get("content-type"))
}

async function safeRemote(url: string | null | undefined): Promise<string | null> {
  if (!url) return null
  const rewritten = rewriteIpfs(url) ?? url
  if (!isSafeLogoUrl(rewritten)) return null
  return (await probeImageUrl(rewritten)) ? rewritten : null
}

async function rpcCall(method: string, params: unknown[]): Promise<unknown> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  for (const endpoint of RPC_ENDPOINTS) {
    const res = await fetchOk(endpoint, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": UA }, body })
    if (!res?.ok) continue
    try {
      const json = (await res.json()) as { result?: unknown }
      if (json.result != null) return json.result
    } catch {
      continue
    }
  }
  return null
}

async function fromAlchemy(address: string): Promise<string | null> {
  const url = alchemyRpcUrl()
  if (!url) return null
  let res: Response | null = null
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": UA },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "alchemy_getTokenMetadata", params: [address] }),
      signal: AbortSignal.timeout(FETCH_MS),
    })
  } catch {
    return null
  }
  if (!res?.ok) return null
  try {
    const json = (await res.json()) as { result?: { logo?: string | null } }
    const logo = json.result?.logo
    if (typeof logo === "string" && logo.trim()) return safeRemote(logo.trim())
  } catch {
    return null
  }
  return null
}

async function fromZoraContractUri(address: string): Promise<string | null> {
  try {
    const data = encodeFunctionData({ abi: contractUriAbi, functionName: "contractURI" })
    const raw = await rpcCall("eth_call", [{ to: address, data }, "latest"])
    if (typeof raw !== "string" || raw === "0x" || raw === "0x0") return null
    const uri = String(decodeFunctionResult({ abi: contractUriAbi, functionName: "contractURI", data: raw as `0x${string}` }))
    const metaUrl = rewriteIpfs(uri, PINATA_IPFS_GATEWAY)
    if (!metaUrl || !isSafeLogoUrl(metaUrl)) return null
    const res = await fetchOk(metaUrl)
    if (!res?.ok) return null
    const ct = res.headers.get("content-type") || ""
    if (/^image\//i.test(ct)) return metaUrl
    const text = await res.text()
    try {
      const image = parseMetadataImage(JSON.parse(text))
      return image ? safeRemote(image) : null
    } catch {
      return null
    }
  } catch {
    return null
  }
}

function isPlaceholderImage(url: string): boolean {
  return /missing\.png|placeholder|default-token|empty-token/i.test(url)
}

async function fromGeckoTerminal(address: string): Promise<string | null> {
  const res = await fetchOk(`https://api.geckoterminal.com/api/v2/networks/base/tokens/${address}`)
  if (!res?.ok) return null
  try {
    const json = (await res.json()) as { data?: { attributes?: { image_url?: string | null } } }
    const url = json.data?.attributes?.image_url
    if (typeof url !== "string" || !url.trim() || isPlaceholderImage(url)) return null
    return safeRemote(url.trim())
  } catch {
    return null
  }
}

async function fromDexScreener(address: string): Promise<string | null> {
  const res = await fetchOk(`https://api.dexscreener.com/tokens/v1/base/${address}`)
  if (res?.ok) {
    try {
      const pairs = (await res.json()) as Array<{ liquidity?: { usd?: number }; info?: { imageUrl?: string } }>
      if (Array.isArray(pairs) && pairs.length) {
        const ranked = [...pairs].sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))
        for (const p of ranked) {
          const hit = await safeRemote(p.info?.imageUrl)
          if (hit) return hit
        }
      }
    } catch {
      /* fall through to CDN probe */
    }
  }
  const cdn = `https://dd.dexscreener.com/ds-data/tokens/base/${address}.png`
  if (await probeImageUrl(cdn)) return cdn
  const lg = `${cdn}?size=lg`
  if (await probeImageUrl(lg)) return lg
  return null
}

async function fromTrustWallet(address: string): Promise<string | null> {
  try {
    const checksum = getAddress(address)
    const urls = [
      `https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/base/assets/${checksum}/logo.png`,
      `https://assets-cdn.trustwallet.com/blockchains/base/assets/${checksum}/logo.png`,
    ]
    for (const url of urls) {
      if (await probeImageUrl(url)) return url
    }
  } catch {
    return null
  }
  return null
}

async function loadJsonList(url: string, pick: (json: unknown) => Map<string, string>): Promise<Map<string, string> | null> {
  const res = await fetchOk(url)
  if (!res?.ok) return null
  try {
    return pick(await res.json())
  } catch {
    return null
  }
}

function logosFromTokenList(json: unknown): Map<string, string> {
  const out = new Map<string, string>()
  const tokens = Array.isArray(json) ? json : (json as { tokens?: unknown[] })?.tokens
  if (Array.isArray(tokens)) {
    for (const t of tokens) {
      if (!t || typeof t !== "object") continue
      const row = t as { address?: string; logoURI?: string; chainId?: number }
      if (row.chainId && row.chainId !== 8453) continue
      const addr = typeof row.address === "string" ? row.address.toLowerCase() : ""
      const logo = typeof row.logoURI === "string" ? row.logoURI : ""
      if (/^0x[0-9a-f]{40}$/.test(addr) && logo) out.set(addr, logo)
    }
  }
  if (json && typeof json === "object" && !Array.isArray(json) && !Array.isArray((json as { tokens?: unknown }).tokens)) {
    for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
      const addr = k.toLowerCase()
      if (!/^0x[0-9a-f]{40}$/.test(addr) || !v || typeof v !== "object") continue
      const logo = (v as { logoURI?: string }).logoURI
      if (typeof logo === "string" && logo) out.set(addr, logo)
    }
  }
  return out
}

async function listLogo(cache: TokenListCache | null, loader: () => Promise<Map<string, string> | null>, address: string): Promise<{ cache: TokenListCache | null; url: string | null }> {
  const now = Date.now()
  let next = cache
  if (!next || now - next.at > LIST_TTL_MS) {
    const logos = await loader()
    next = logos ? { at: now, logos } : cache && now - cache.at < LIST_TTL_MS * 2 ? cache : null
  }
  const url = next?.logos.get(address) ?? null
  return { cache: next, url }
}

async function from1inch(address: string): Promise<string | null> {
  const loaded = await listLogo(inchList, () => loadJsonList("https://tokens.1inch.io/v1.2/8453", logosFromTokenList), address)
  inchList = loaded.cache
  if (loaded.url) {
    const hit = await safeRemote(loaded.url)
    if (hit) return hit
  }
  const direct = `https://tokens.1inch.io/${address}.png`
  if (await probeImageUrl(direct)) return direct
  return null
}

async function fromCoinbaseLists(address: string): Promise<string | null> {
  // Coinbase does not publish a stable public contract-keyed list; try known
  // community mirrors and the CoinGecko Base list (contract-keyed logos).
  const loaded = await listLogo(coinbaseList, async () => {
    const urls = [
      "https://tokens.coingecko.com/base/all.json",
      "https://tokens.coingecko.com/base/short.json",
    ]
    const merged = new Map<string, string>()
    for (const url of urls) {
      const part = await loadJsonList(url, logosFromTokenList)
      if (part) for (const [k, v] of part) if (!merged.has(k)) merged.set(k, v)
    }
    return merged.size ? merged : null
  }, address)
  coinbaseList = loaded.cache
  if (loaded.url) return safeRemote(loaded.url)
  return null
}

/**
 * Resolve a logo for any Base token (or native ETH) by contract address.
 * Order: pinned lore override → Alchemy metadata → Zora/contractURI (+ IPFS)
 * → GeckoTerminal → DexScreener → Trust Wallet assets → 1inch list → Coinbase/CoinGecko lists.
 */
export async function resolveTokenLogo(address: string): Promise<LogoResult> {
  if (!isTokenAddress(address)) return { source: "miss", url: null }
  const addr = normalizeTokenAddress(address)
  const pin = pinnedLogo(addr)
  if (pin) return { source: "pinned", url: pin }

  const cached = logoCacheGet(addr)
  if (cached) return cached

  let result: LogoResult = { source: "miss", url: null }
  if (addr !== NATIVE_ETH_ADDRESS) {
    const steps: Array<[Exclude<LogoSource, "pinned">, () => Promise<string | null>]> = [
      ["alchemy", () => fromAlchemy(addr)],
      ["zora", () => fromZoraContractUri(addr)],
      ["geckoterminal", () => fromGeckoTerminal(addr)],
      ["dexscreener", () => fromDexScreener(addr)],
      ["trustwallet", () => fromTrustWallet(addr)],
      ["1inch", () => from1inch(addr)],
      ["coinbase", () => fromCoinbaseLists(addr)],
    ]
    for (const [source, fn] of steps) {
      try {
        const url = await fn()
        if (url) {
          result = { source, url }
          break
        }
      } catch {
        // Continue the chain. Do not log — some branches talk to keyed endpoints.
      }
    }
  }

  logoCacheSet(addr, result)
  return result
}

export function sniffImageContentType(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png"
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg"
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49) return "image/gif"
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49) return "image/webp"
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 64)).trimStart()
  if (head.startsWith("<svg") || head.startsWith("<?xml")) return "image/svg+xml"
  return null
}
