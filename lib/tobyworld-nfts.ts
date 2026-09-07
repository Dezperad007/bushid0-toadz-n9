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
}

export const TOBYWORLD_NFT_COLLECTIONS: Record<NftCollectionKey, NftCollectionMeta> = {
  LORE: {
    key: "LORE",
    name: "Lore",
    shortName: "Lore",
    address: "0x08f74Dd2913d7A7a4C7339B9106AE14654265b62",
    standard: "ERC-721",
    tagline: "Chapters of the TobyWorld story, minted as artifacts.",
  },
  SEED: {
    key: "SEED",
    name: "Taboshi Seeds",
    shortName: "Seeds",
    address: "0x02C97bfFEAe8406A3050C83185314B001D84b802",
    standard: "ERC-1155",
    tagline: "Seeds of Taboshi. Plant them, stack them, watch them grow.",
  },
  DEEDS: {
    key: "DEEDS",
    name: "Tobyworld Canonical Lore Land Deeds",
    shortName: "Land Deeds",
    address: "0x0495601af6f86efb14c9d478ea46b2aa09cb164a",
    standard: "ERC-721",
    tagline: "Deeds to canonical land in TobyWorld. Own a piece of the map.",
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
  configured: boolean
  totalUnique: number
  totalUnits: number
  collections: CollectionHoldings[]
  fetchedAt: string
}

function ipfsToHttp(url: string | null | undefined): string | null {
  if (!url) return null
  if (url.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${url.slice("ipfs://".length).replace(/^ipfs\//, "")}`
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

/**
 * Fetch every TobyWorld NFT a wallet owns. Pages through Alchemy until done
 * (capped so a whale wallet can't run the function forever).
 */
export async function fetchTobyworldNfts(owner: string): Promise<NftHoldingsResult> {
  const key = process.env.ALCHEMY_API_KEY
  const address = owner.toLowerCase()
  const emptyCollections = (): CollectionHoldings[] =>
    Object.values(TOBYWORLD_NFT_COLLECTIONS).map((c) => ({ collection: c, uniqueCount: 0, totalUnits: 0, items: [] }))

  if (!key) {
    return {
      address,
      configured: false,
      totalUnique: 0,
      totalUnits: 0,
      collections: emptyCollections(),
      fetchedAt: new Date().toISOString(),
    }
  }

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
    totalUnique: grouped.reduce((s, g) => s + g.uniqueCount, 0),
    totalUnits: grouped.reduce((s, g) => s + g.totalUnits, 0),
    collections: grouped,
    fetchedAt: new Date().toISOString(),
  }
}
