/**
 * TobyWorld NFT collections tracked by the app.
 *
 * Contract types were verified on-chain via supportsInterface():
 *   LORE     -> ERC-721  (name "Lore")
 *   SEED     -> ERC-1155 (name "Taboshi Seeds", single token id 1)
 *   TABOSHI1 -> ERC-1155 (contract name "twpot", token ids 1 and 2)
 *   DEEDS    -> ERC-721  (name "Tobyworld Canonical Lore Land Deeds")
 *
 * How holdings are read:
 *   - ERC-1155 balances come straight from the chain (balanceOf) because the
 *     token ids are known and fixed. No indexer can lag or miss them.
 *   - ERC-721 token ids come from Blockscout's holder-filtered instance list,
 *     but each token's metadata is resolved from its on-chain tokenURI. Indexers
 *     cache the pre-reveal "Sealed" metadata for Land Deeds; the contract's
 *     tokenURI is the source of truth for the revealed, per-token artwork.
 */

export type NftCollectionKey = "LORE" | "SEED" | "TABOSHI1" | "DEEDS"

export interface NftCollectionMeta {
  key: NftCollectionKey
  name: string
  shortName: string
  address: string
  standard: "ERC-721" | "ERC-1155"
  /** Fixed token ids for ERC-1155 collections; read directly via balanceOf. */
  tokenIds?: string[]
  /** One-line flavor shown in the gallery header. */
  tagline: string
  /** Shown when a token publishes no image of its own (Seeds / Taboshi1 have no metadata). */
  fallbackImage: string
}

export const TOBYWORLD_NFT_COLLECTIONS: Record<NftCollectionKey, NftCollectionMeta> = {
  LORE: {
    key: "LORE",
    name: "Lore",
    shortName: "Lore",
    address: "0x08f74Dd2913d7A7a4C7339B9106AE14654265b62",
    standard: "ERC-721",
    tagline: "Chapters of the TobyWorld story, minted as artifacts.",
    fallbackImage: "/nft/taboshi-seed.png",
  },
  SEED: {
    key: "SEED",
    name: "Taboshi Seeds",
    shortName: "Seeds",
    address: "0x02C97bfFEAe8406A3050C83185314B001D84b802",
    standard: "ERC-1155",
    tokenIds: ["1"],
    tagline: "Seeds of Taboshi. Plant them, stack them, watch them grow.",
    fallbackImage: "/nft/taboshi-seed.png",
  },
  TABOSHI1: {
    key: "TABOSHI1",
    name: "Taboshi1",
    shortName: "Taboshi1",
    address: "0x5c0bf08936bccfbb6af24b4648a9fb365caa2f4e",
    standard: "ERC-1155",
    tokenIds: ["1", "2"],
    tagline: "The first Taboshi. A seed that took root.",
    fallbackImage: "/nft/taboshi1.png",
  },
  DEEDS: {
    key: "DEEDS",
    name: "Tobyworld Canonical Lore Land Deeds",
    shortName: "Land Deeds",
    address: "0x0495601af6f86efb14c9d478ea46b2aa09cb164a",
    standard: "ERC-721",
    tagline: "Deeds to canonical land in TobyWorld. Own a piece of the map.",
    fallbackImage: "/nft/taboshi-seed.png",
  },
}

export const NFT_COLLECTION_ADDRESSES = Object.values(TOBYWORLD_NFT_COLLECTIONS).map((c) => c.address.toLowerCase())

export function getNftCollectionByAddress(address: string): NftCollectionMeta | null {
  const lower = address.toLowerCase()
  return Object.values(TOBYWORLD_NFT_COLLECTIONS).find((c) => c.address.toLowerCase() === lower) ?? null
}

export interface NftTrait {
  traitType: string
  value: string
}

export interface OwnedNft {
  collection: NftCollectionKey
  tokenId: string
  name: string
  description: string
  image: string | null
  /** Units held. Always "1" for ERC-721; can be large for ERC-1155 Seeds. */
  balance: number
  traits: NftTrait[]
  standard: "ERC-721" | "ERC-1155"
}

export interface CollectionHoldings {
  collection: NftCollectionMeta
  /** Distinct token ids held. */
  uniqueCount: number
  /** Total units held (sums ERC-1155 balances). */
  totalUnits: number
  items: OwnedNft[]
}

export interface NftHoldingsResult {
  address: string
  /** Always true now that a keyless source exists; kept for client compatibility. */
  configured: boolean
  source: "onchain+blockscout"
  /** Collections whose source failed this request; their counts are unknown, not zero. */
  unavailable: NftCollectionKey[]
  totalUnique: number
  totalUnits: number
  collections: CollectionHoldings[]
  fetchedAt: string
}

// ---------------------------------------------------------------------------
// IPFS helpers
// ---------------------------------------------------------------------------

/**
 * Gateways that still serve raw content to servers, fastest first. Most public
 * gateways (ipfs.io, dweb.link, w3s.link, nftstorage.link, cloudflare) switched
 * to service-worker-only mode in 2026 and now return an HTML notice, and
 * gateway.pinata.cloud rate-limits bursts hard (429). The Alchemy, Zora, and
 * Rarible gateways were measured to absorb a 10-wide burst without throttling.
 */
export const IPFS_GATEWAYS = [
  "https://alchemy.mypinata.cloud/ipfs/",
  "https://magic.decentralized-content.com/ipfs/",
  "https://ipfs.raribleuserdata.com/ipfs/",
  "https://gateway.pinata.cloud/ipfs/",
]

/**
 * Rotate the gateway order per request so a burst of lookups (one wallet can
 * hold dozens of deeds) is spread across providers instead of hammering the
 * first one into a 429.
 */
function gatewayOrderFor(seed: string): string[] {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const start = h % IPFS_GATEWAYS.length
  return [...IPFS_GATEWAYS.slice(start), ...IPFS_GATEWAYS.slice(0, start)]
}

/** Extract "<cid>/<path>" from any ipfs:// URI or gateway URL; null if not IPFS. */
export function extractIpfsPath(url: string | null | undefined): string | null {
  if (!url) return null
  if (url.startsWith("ipfs://")) return url.slice("ipfs://".length).replace(/^ipfs\//, "")
  const pathGateway = url.match(/^https?:\/\/[^/]+\/ipfs\/(.+)$/i)
  if (pathGateway) return pathGateway[1]
  const subdomainGateway = url.match(/^https?:\/\/([a-z0-9]+)\.ipfs\.[^/]+\/?(.*)$/i)
  if (subdomainGateway) return `${subdomainGateway[1]}${subdomainGateway[2] ? `/${subdomainGateway[2]}` : ""}`
  return null
}

/**
 * Route every IPFS reference through our same-origin image proxy
 * (/api/nfts/image). Public gateways are blocked or throttled inside several
 * embedded webviews, so loading them directly means the art never renders.
 */
function ipfsToHttp(url: string | null | undefined): string | null {
  if (!url) return null
  const path = extractIpfsPath(url)
  if (path) return `/api/nfts/image?cid=${encodeURIComponent(path)}`
  if (url.startsWith("ar://")) return `https://arweave.net/${url.slice("ar://".length)}`
  return url
}

function normalizeTraits(raw: unknown): NftTrait[] {
  if (!raw) return []
  if (Array.isArray(raw)) {
    return raw
      .map((a: any) => {
        const traitType = String(a?.trait_type ?? a?.traitType ?? a?.key ?? a?.name ?? "").trim()
        const value = a?.value
        if (!traitType || value === undefined || value === null || value === "") return null
        return { traitType, value: String(value) }
      })
      .filter((t): t is NftTrait => t !== null)
  }
  if (typeof raw === "object") {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
      .map(([k, v]) => ({ traitType: k, value: String(v) }))
  }
  return []
}

// ---------------------------------------------------------------------------
// JSON-RPC (Base mainnet)
// ---------------------------------------------------------------------------

// Ordered by how well each handles JSON-RPC batches: mainnet.base.org rate-limits
// batches and drpc's free tier caps them at 3, so the public nodes that accept
// larger batches go first and the env-configured URLs act as fallbacks.
const RPC_URLS = [
  "https://base-rpc.publicnode.com",
  "https://1rpc.io/base",
  "https://base-mainnet.public.blastapi.io",
  process.env.BASE_RPC_URL,
  process.env.BASE_RPC_URL_2,
  "https://mainnet.base.org",
].filter((u): u is string => Boolean(u))

const SELECTOR = {
  tokenURI: "0xc87b56dd", // tokenURI(uint256)
  balanceOf1155: "0x00fdd58e", // balanceOf(address,uint256)
}

const pad32 = (hex: string) => hex.replace(/^0x/, "").padStart(64, "0")
const encodeUint = (n: string | number | bigint) => pad32(BigInt(n).toString(16))
const encodeAddress = (a: string) => pad32(a.toLowerCase())

/** Decode a single ABI-encoded `string` return value. */
function decodeString(hex: string | null | undefined): string {
  if (!hex || hex === "0x" || hex.length < 130) return ""
  const body = hex.slice(2)
  const offset = Number.parseInt(body.slice(0, 64), 16) * 2
  const length = Number.parseInt(body.slice(offset, offset + 64), 16) * 2
  return Buffer.from(body.slice(offset + 64, offset + 64 + length), "hex").toString("utf8")
}

interface RpcCall {
  to: string
  data: string
}

// Every Base RPC we use (public and private) rejects batches above 10 calls.
const RPC_BATCH_LIMIT = 10

/** Batched eth_call; returns raw hex results in order (null where a call reverted). */
async function ethCallBatch(calls: RpcCall[]): Promise<(string | null)[]> {
  if (calls.length === 0) return []
  if (calls.length > RPC_BATCH_LIMIT) {
    const chunks: RpcCall[][] = []
    for (let i = 0; i < calls.length; i += RPC_BATCH_LIMIT) chunks.push(calls.slice(i, i + RPC_BATCH_LIMIT))
    const results = await Promise.all(chunks.map((chunk) => ethCallBatch(chunk)))
    return results.flat()
  }
  const body = calls.map((c, i) => ({
    jsonrpc: "2.0",
    id: i,
    method: "eth_call",
    params: [{ to: c.to, data: c.data }, "latest"],
  }))
  let lastError: unknown
  for (const url of RPC_URLS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      })
      if (!res.ok) throw new Error(`RPC ${res.status}`)
      const json = await res.json()
      // A top-level error object (not an array) means the whole batch was rejected.
      if (!Array.isArray(json)) throw new Error(json?.error?.message ?? "Malformed RPC batch response")
      // Some providers echo the request id back as a string, so key by String(id).
      const byId = new Map<string, string | null>()
      for (const r of json) byId.set(String(r.id), r.error ? null : (r.result ?? null))
      return calls.map((_, i) => byId.get(String(i)) ?? null)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error("All RPC endpoints failed")
}

// ---------------------------------------------------------------------------
// Metadata resolution (tokenURI -> JSON)
// ---------------------------------------------------------------------------

interface TokenMetadata {
  name?: string
  description?: string
  image?: string
  attributes?: unknown
}

// IPFS content is immutable, so once a URI resolves we can keep it for the
// life of the process. Bounded so a long-running instance can't grow forever.
const metadataCache = new Map<string, TokenMetadata>()
const METADATA_CACHE_MAX = 5000

function parseDataUri(uri: string): TokenMetadata | null {
  const match = uri.match(/^data:application\/json(;base64)?,(.*)$/s)
  if (!match) return null
  try {
    const payload = match[1] ? Buffer.from(match[2], "base64").toString("utf8") : decodeURIComponent(match[2])
    return JSON.parse(payload)
  } catch {
    return null
  }
}

async function fetchTokenMetadata(uri: string): Promise<TokenMetadata | null> {
  const cached = metadataCache.get(uri)
  if (cached) return cached

  const remember = (meta: TokenMetadata) => {
    if (metadataCache.size >= METADATA_CACHE_MAX) metadataCache.delete(metadataCache.keys().next().value as string)
    metadataCache.set(uri, meta)
    return meta
  }

  const inline = parseDataUri(uri)
  if (inline) return remember(inline)

  const ipfsPath = extractIpfsPath(uri)
  const candidates = ipfsPath ? gatewayOrderFor(ipfsPath).map((g) => `${g}${ipfsPath}`) : [uri]

  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
        next: { revalidate: 86_400 },
      })
      if (!res.ok) continue
      const text = await res.text()
      // Some gateways return an HTML notice with a 200; make sure it's JSON.
      if (!text.trimStart().startsWith("{")) continue
      return remember(JSON.parse(text))
    } catch {
      // try the next gateway
    }
  }
  return null
}

/**
 * Last resort when every gateway refuses: Blockscout keeps a cached copy of
 * each instance's metadata. It can lag a reveal, which is why it's not first.
 */
async function fetchBlockscoutMetadata(collection: NftCollectionMeta, tokenId: string): Promise<TokenMetadata | null> {
  try {
    const res = await fetch(`https://base.blockscout.com/api/v2/tokens/${collection.address}/instances/${tokenId}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
      next: { revalidate: 3600 },
    })
    if (!res.ok) return null
    const data = await res.json()
    const meta = data?.metadata
    return meta && typeof meta === "object" ? (meta as TokenMetadata) : null
  } catch {
    return null
  }
}

/** Run `fn` over `items` with at most `limit` in flight at once. */
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return results
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Blockscout's public API returns sporadic 500s; a short retry clears most of them. */
async function fetchJsonWithRetry(url: string, attempts = 3): Promise<any> {
  let lastError: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
        next: { revalidate: 60 },
      })
      if (res.ok) return await res.json()
      lastError = new Error(`HTTP ${res.status}`)
      if (res.status < 500 && res.status !== 429) break
    } catch (error) {
      lastError = error
    }
    await sleep(400 * (i + 1))
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/** ERC-721: which token ids does this wallet hold? (Blockscout, paged.) */
async function fetchOwned721TokenIds(address: string, collection: NftCollectionMeta): Promise<string[]> {
  const MAX_PAGES = 6
  const ids: string[] = []
  let nextParams: Record<string, unknown> | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const qs = new URLSearchParams({ holder_address_hash: address })
    if (nextParams) for (const [k, v] of Object.entries(nextParams)) qs.set(k, String(v))
    const data = await fetchJsonWithRetry(
      `https://base.blockscout.com/api/v2/tokens/${collection.address}/instances?${qs}`,
    )
    for (const raw of data?.items ?? []) if (raw?.id != null) ids.push(String(raw.id))
    nextParams = data?.next_page_params ?? null
    if (!nextParams) break
  }
  return ids
}

/** ERC-721: resolve on-chain tokenURI for each id and hydrate metadata. */
async function fetch721Holdings(address: string, collection: NftCollectionMeta): Promise<OwnedNft[]> {
  const ids = await fetchOwned721TokenIds(address, collection)
  if (ids.length === 0) return []

  const uris = await ethCallBatch(
    ids.map((id) => ({ to: collection.address, data: `${SELECTOR.tokenURI}${encodeUint(id)}` })),
  )

  const tokens = ids.map((tokenId, i) => ({ tokenId, uri: decodeString(uris[i]) }))

  // Many tokens share one URI (pre-reveal Lore); dedupe so the gateway sees each once.
  const distinctUris = [...new Set(tokens.map((t) => t.uri).filter(Boolean))]
  const metaByUri = new Map<string, TokenMetadata | null>()
  await mapWithConcurrency(distinctUris, 8, async (uri) => {
    metaByUri.set(uri, await fetchTokenMetadata(uri))
  })

  return mapWithConcurrency(tokens, 8, async ({ tokenId, uri }) => {
    const meta = (uri ? metaByUri.get(uri) : null) ?? (await fetchBlockscoutMetadata(collection, tokenId))
    return {
      collection: collection.key,
      tokenId,
      name: String(meta?.name ?? `${collection.shortName} #${tokenId}`),
      description: String(meta?.description ?? ""),
      image: ipfsToHttp(meta?.image),
      balance: 1,
      traits: normalizeTraits(meta?.attributes),
      standard: "ERC-721" as const,
    }
  })
}

/** ERC-1155 with fixed ids: read balances straight from the chain. */
async function fetch1155Holdings(address: string, collection: NftCollectionMeta): Promise<OwnedNft[]> {
  const ids = collection.tokenIds ?? []
  const results = await ethCallBatch(
    ids.map((id) => ({
      to: collection.address,
      data: `${SELECTOR.balanceOf1155}${encodeAddress(address)}${encodeUint(id)}`,
    })),
  )
  const items: OwnedNft[] = []
  ids.forEach((tokenId, i) => {
    const raw = results[i]
    if (!raw || raw === "0x") return
    const balance = Number(BigInt(raw))
    if (balance <= 0) return
    items.push({
      collection: collection.key,
      tokenId,
      name: ids.length > 1 ? `${collection.shortName} #${tokenId}` : collection.name,
      description: "",
      image: null,
      balance,
      traits: [],
      standard: "ERC-1155",
    })
  })
  return items
}

/**
 * Fetch every TobyWorld NFT a wallet owns. Collections are fetched
 * independently so one failing source degrades to a partial result (flagged in
 * `unavailable`) instead of failing the whole vault.
 */
export async function fetchTobyworldNfts(owner: string): Promise<NftHoldingsResult> {
  const address = owner.toLowerCase()

  const perCollection = await Promise.all(
    Object.values(TOBYWORLD_NFT_COLLECTIONS).map(async (collection) => {
      try {
        const items =
          collection.standard === "ERC-1155"
            ? await fetch1155Holdings(address, collection)
            : await fetch721Holdings(address, collection)
        return { collection, items, ok: true as const }
      } catch (error) {
        console.error(`[v0] NFT fetch failed for ${collection.key}:`, error)
        return { collection, items: [] as OwnedNft[], ok: false as const }
      }
    }),
  )

  const unavailable = perCollection.filter((c) => !c.ok).map((c) => c.collection.key)
  if (unavailable.length === perCollection.length) throw new Error("Every NFT source is unavailable right now")

  const grouped: CollectionHoldings[] = perCollection.map(({ collection, items }) => {
    for (const item of items) if (!item.image) item.image = collection.fallbackImage
    items.sort((a, b) => {
      const ai = Number(a.tokenId)
      const bi = Number(b.tokenId)
      return Number.isFinite(ai) && Number.isFinite(bi) ? ai - bi : a.tokenId.localeCompare(b.tokenId)
    })
    return {
      collection,
      uniqueCount: items.length,
      totalUnits: items.reduce((s, i) => s + i.balance, 0),
      items,
    }
  })

  return {
    address,
    configured: true,
    source: "onchain+blockscout",
    unavailable,
    totalUnique: grouped.reduce((s, g) => s + g.uniqueCount, 0),
    totalUnits: grouped.reduce((s, g) => s + g.totalUnits, 0),
    collections: grouped,
    fetchedAt: new Date().toISOString(),
  }
}
