/**
 * TobyWorld NFT collections tracked by the app.
 *
 * Contract types were verified on-chain via supportsInterface():
 *   LORE  -> ERC-721  (name "Lore")
 *   SEED  -> ERC-1155 (name "Taboshi Seeds", semi-fungible: a wallet can hold
 *                      many units of the same token id)
 *   DEEDS -> ERC-721  (name "Tobyworld Canonical Lore Land Deeds")
 *
 * Holdings are read through Alchemy's NFT API. It is the only source found that
 * reliably returns owner-filtered items WITH image + attributes for these
 * contracts: the public Blockscout endpoints returned 500s / empty pages, none of
 * the contracts implement ERC721Enumerable, and public RPCs rate-limit the log
 * scans that would otherwise be needed.
 */

export type NftCollectionKey = "LORE" | "SEED" | "DEEDS"

export interface NftCollectionMeta {
  key: NftCollectionKey
  name: string
  shortName: string
  address: string
  standard: "ERC-721" | "ERC-1155"
  /** One-line flavor shown in the gallery header. */
  tagline: string
  /** Shown when a token publishes no image of its own (e.g. Seeds have no metadata). */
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
    tagline: "Seeds of Taboshi. Plant them, stack them, watch them grow.",
    fallbackImage: "/nft/taboshi-seed.png",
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
  source: "alchemy" | "blockscout"
  /** Collections whose source failed this request; their counts are unknown, not zero. */
  unavailable: NftCollectionKey[]
  totalUnique: number
  totalUnits: number
  collections: CollectionHoldings[]
  fetchedAt: string
}

/**
 * Route every IPFS reference through our same-origin image proxy
 * (/api/nfts/image). Indexers hand back a mix of ipfs:// URIs and third-party
 * gateway links (dweb.link, cloudflare-ipfs, ...); public gateways are blocked
 * or throttled inside several embedded webviews, so loading them directly means
 * the art never renders. Extract the CID path and let the server fetch it.
 */
function ipfsToHttp(url: string | null | undefined): string | null {
  if (!url) return null
  const proxied = (cidPath: string) => `/api/nfts/image?cid=${encodeURIComponent(cidPath)}`
  if (url.startsWith("ipfs://")) return proxied(url.slice("ipfs://".length).replace(/^ipfs\//, ""))
  if (url.startsWith("ar://")) return `https://arweave.net/${url.slice("ar://".length)}`
  const pathGateway = url.match(/^https?:\/\/[^/]+\/ipfs\/(.+)$/i)
  if (pathGateway) return proxied(pathGateway[1])
  const subdomainGateway = url.match(/^https?:\/\/([a-z0-9]+)\.ipfs\.[^/]+\/?(.*)$/i)
  if (subdomainGateway) return proxied(`${subdomainGateway[1]}${subdomainGateway[2] ? `/${subdomainGateway[2]}` : ""}`)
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

function normalizeAlchemyNft(nft: any): OwnedNft | null {
  const collection = getNftCollectionByAddress(nft?.contract?.address ?? "")
  if (!collection) return null
  const meta = nft?.raw?.metadata ?? {}
  const image =
    ipfsToHttp(nft?.image?.cachedUrl) ??
    ipfsToHttp(nft?.image?.thumbnailUrl) ??
    ipfsToHttp(nft?.image?.originalUrl) ??
    ipfsToHttp(nft?.image?.pngUrl) ??
    ipfsToHttp(meta?.image ?? meta?.image_url) ??
    null
  const tokenId = String(nft?.tokenId ?? "")
  return {
    collection: collection.key,
    tokenId,
    name: String(nft?.name ?? meta?.name ?? `${collection.shortName} #${tokenId}`),
    description: String(nft?.description ?? meta?.description ?? ""),
    image,
    balance: Math.max(1, Number(nft?.balance ?? 1) || 1),
    traits: normalizeTraits(meta?.attributes ?? meta?.properties),
    standard: nft?.tokenType === "ERC1155" ? "ERC-1155" : "ERC-721",
  }
}

function normalizeBlockscoutInstance(inst: any, collection: NftCollectionMeta): OwnedNft | null {
  const tokenId = String(inst?.id ?? "")
  if (!tokenId) return null
  const meta = inst?.metadata ?? {}
  // Prefer the raw ipfs:// reference (metadata.image / media_url) over
  // Blockscout's pre-resolved image_url so every image goes through our gateway.
  const image =
    ipfsToHttp(meta?.image ?? meta?.image_url) ?? ipfsToHttp(inst?.media_url) ?? ipfsToHttp(inst?.image_url) ?? null
  const standard: OwnedNft["standard"] = inst?.token?.type === "ERC-1155" ? "ERC-1155" : "ERC-721"
  return {
    collection: collection.key,
    tokenId,
    name: String(meta?.name ?? `${collection.shortName} #${tokenId}`),
    description: String(meta?.description ?? ""),
    image,
    balance: Math.max(1, Number(inst?.value ?? 1) || 1),
    traits: normalizeTraits(meta?.attributes ?? meta?.properties),
    standard,
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Blockscout's public API returns sporadic 500s; a short retry clears most of them. */
async function fetchJsonWithRetry(url: string, attempts = 3): Promise<any> {
  let lastError: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" }, next: { revalidate: 60 } })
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

/**
 * Keyless source: Blockscout's per-token instance listing filtered by holder.
 * One request per collection, paging if a wallet holds > 50 of one kind.
 * Collections are fetched independently so one flaky response degrades to a
 * partial result instead of failing the whole vault.
 */
async function fetchViaBlockscout(address: string): Promise<{ items: OwnedNft[]; failed: NftCollectionKey[] }> {
  const MAX_PAGES = 4

  const perCollection = await Promise.all(
    Object.values(TOBYWORLD_NFT_COLLECTIONS).map(async (collection) => {
      const items: OwnedNft[] = []
      let nextParams: Record<string, unknown> | null = null
      try {
        for (let page = 0; page < MAX_PAGES; page++) {
          const qs = new URLSearchParams({ holder_address_hash: address })
          if (nextParams) for (const [k, v] of Object.entries(nextParams)) qs.set(k, String(v))
          const data = await fetchJsonWithRetry(
            `https://base.blockscout.com/api/v2/tokens/${collection.address}/instances?${qs}`,
          )
          for (const raw of data?.items ?? []) {
            const n = normalizeBlockscoutInstance(raw, collection)
            if (n) items.push(n)
          }
          nextParams = data?.next_page_params ?? null
          if (!nextParams) break
        }
        return { key: collection.key, items, ok: true as const }
      } catch (error) {
        console.error(`[v0] Blockscout ${collection.key} fetch failed:`, error)
        return { key: collection.key, items, ok: false as const }
      }
    }),
  )

  const failed = perCollection.filter((c) => !c.ok).map((c) => c.key)
  if (failed.length === perCollection.length) throw new Error("Blockscout unavailable for every collection")
  return { items: perCollection.flatMap((c) => c.items), failed }
}

/** Alchemy source (used when a key is configured): richer cached images. */
async function fetchViaAlchemy(address: string, key: string): Promise<OwnedNft[]> {
  const items: OwnedNft[] = []
  let pageKey: string | undefined
  const MAX_PAGES = 5

  for (let page = 0; page < MAX_PAGES; page++) {
    const qs = new URLSearchParams({ owner: address, withMetadata: "true", pageSize: "100" })
    for (const addr of NFT_COLLECTION_ADDRESSES) qs.append("contractAddresses[]", addr)
    if (pageKey) qs.set("pageKey", pageKey)

    const res = await fetch(`https://base-mainnet.g.alchemy.com/nft/v3/${key}/getNFTsForOwner?${qs}`, {
      headers: { Accept: "application/json" },
      next: { revalidate: 60 },
    })
    if (!res.ok) {
      const text = await res.text().catch(() => "")
      throw new Error(`Alchemy NFT API ${res.status}: ${text.slice(0, 200)}`)
    }
    const data = await res.json()
    for (const raw of data?.ownedNfts ?? []) {
      const n = normalizeAlchemyNft(raw)
      if (n) items.push(n)
    }
    pageKey = data?.pageKey
    if (!pageKey) break
  }
  return items
}

/**
 * Fetch every TobyWorld NFT a wallet owns. Alchemy is preferred when a key is
 * set; otherwise (or if Alchemy fails) fall back to keyless Blockscout so the
 * vault works regardless of env configuration.
 */
export async function fetchTobyworldNfts(owner: string): Promise<NftHoldingsResult> {
  const key = process.env.ALCHEMY_API_KEY?.trim()
  const address = owner.toLowerCase()
  const emptyCollections = (): CollectionHoldings[] =>
    Object.values(TOBYWORLD_NFT_COLLECTIONS).map((c) => ({ collection: c, uniqueCount: 0, totalUnits: 0, items: [] }))

  let items: OwnedNft[] | null = null
  let source: NftHoldingsResult["source"] = "blockscout"
  let unavailable: NftCollectionKey[] = []

  if (key) {
    try {
      items = await fetchViaAlchemy(address, key)
      source = "alchemy"
    } catch (error) {
      console.error("[v0] Alchemy NFT fetch failed, falling back to Blockscout:", error)
    }
  }
  if (items === null) {
    const result = await fetchViaBlockscout(address)
    items = result.items
    unavailable = result.failed
  }

  // Some collections (Taboshi Seeds ERC-1155) publish no token metadata, so
  // give them the collection artwork rather than an empty frame.
  for (const item of items) {
    if (!item.image) item.image = TOBYWORLD_NFT_COLLECTIONS[item.collection].fallbackImage
  }

  const grouped = emptyCollections()
  for (const item of items) {
    const bucket = grouped.find((g) => g.collection.key === item.collection)
    if (!bucket) continue
    bucket.items.push(item)
    bucket.uniqueCount += 1
    bucket.totalUnits += item.balance
  }
  for (const g of grouped) {
    g.items.sort((a, b) => {
      const ai = Number(a.tokenId)
      const bi = Number(b.tokenId)
      return Number.isFinite(ai) && Number.isFinite(bi) ? ai - bi : a.tokenId.localeCompare(b.tokenId)
    })
  }

  return {
    address,
    configured: true,
    source,
    unavailable,
    totalUnique: grouped.reduce((s, g) => s + g.uniqueCount, 0),
    totalUnits: grouped.reduce((s, g) => s + g.totalUnits, 0),
    collections: grouped,
    fetchedAt: new Date().toISOString(),
  }
}
