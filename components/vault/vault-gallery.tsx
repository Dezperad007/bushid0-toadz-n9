"use client"

import { useMemo, useState } from "react"
import useSWR from "swr"
import { ArrowDownWideNarrow, RefreshCw } from "lucide-react"
import { NftCard } from "@/components/vault/nft-card"
import { NftDetailSheet } from "@/components/vault/nft-detail-sheet"
import { RarityIndexPanel, useRarityStatus } from "@/components/vault/rarity-index-panel"
import {
  TOBYWORLD_NFT_COLLECTIONS,
  type CollectionHoldings,
  type NftCollectionKey,
  type NftHoldingsResult,
  type OwnedNft,
} from "@/lib/tobyworld-nfts"

const fetcher = async (url: string) => {
  const res = await fetch(url)
  const json = await res.json()
  if (!res.ok) throw new Error(json?.error || "Failed to load NFTs")
  return json as NftHoldingsResult
}

/** Shared by the gallery and the page so wallet counts and the grid read one cache entry. */
export function useVaultHoldings(addresses: string[]) {
  const key = addresses.length > 0 ? `/api/nfts?address=${[...addresses].sort().join(",")}` : null
  return useSWR(key, fetcher, { revalidateOnFocus: false, dedupingInterval: 60_000 })
}

type Filter = NftCollectionKey | "ALL"
type Sort = "id" | "rarity"

interface VaultGalleryProps {
  addresses: string[]
  /** Restrict the view to one wallet; null shows everything combined. */
  focus: string | null
  /** Friendly names per lowercase address for holder chips. */
  walletNames: Record<string, string>
  onOpenExternal: (url: string) => void
}

/** Narrow every holding to one wallet, recomputing ERC-1155 balances from that wallet's share. */
function applyFocus(collections: CollectionHoldings[], focus: string | null): CollectionHoldings[] {
  if (!focus) return collections
  return collections.map((c) => {
    const items = c.items
      .map((item) => {
        const mine = item.holders.filter((h) => h.address === focus)
        if (mine.length === 0) return null
        return { ...item, holders: mine, balance: mine.reduce((s, h) => s + h.balance, 0) }
      })
      .filter((i): i is OwnedNft => i !== null)
    return { ...c, items, uniqueCount: items.length, totalUnits: items.reduce((s, i) => s + i.balance, 0) }
  })
}

export function VaultGallery({ addresses, focus, walletNames, onOpenExternal }: VaultGalleryProps) {
  const { data, error, isLoading, isValidating, mutate } = useVaultHoldings(addresses)
  const { data: rarityStatus } = useRarityStatus()
  const [filter, setFilter] = useState<Filter>("ALL")
  const [sort, setSort] = useState<Sort>("id")
  const [selected, setSelected] = useState<OwnedNft | null>(null)

  const collections = useMemo(() => (data ? applyFocus(data.collections, focus) : []), [data, focus])
  const totalUnique = collections.reduce((s, c) => s + c.uniqueCount, 0)

  const visible = useMemo(() => {
    const buckets = filter === "ALL" ? collections : collections.filter((c) => c.collection.key === filter)
    const items = buckets.flatMap((c) => c.items)
    if (sort === "rarity") {
      return [...items].sort((a, b) => {
        if (a.rarity && b.rarity) return a.rarity.rank - b.rarity.rank
        if (a.rarity) return -1
        if (b.rarity) return 1
        return 0
      })
    }
    return items
  }, [collections, filter, sort])

  if (isLoading) return <VaultSkeleton />

  if (error) {
    return (
      <div className="rounded-lg border border-red-500/40 bg-red-950/20 p-5 text-center">
        <div className="font-serif tracking-wide text-red-300">The vault door is stuck.</div>
        <p className="mt-1 text-sm text-gray-400">{error.message}</p>
        <button
          type="button"
          onClick={() => mutate()}
          className="mt-3 rounded bg-[#7B61FF] px-4 py-1.5 text-sm text-white hover:bg-[#1652F0]"
        >
          Try again
        </button>
      </div>
    )
  }

  if (!data) return null

  const unavailable = new Set<NftCollectionKey>(data.unavailable ?? [])
  const hasRankable = visible.some((n) => n.rarity)
  const rarityCollection: NftCollectionKey | null =
    filter === "DEEDS" || filter === "LORE"
      ? filter
      : filter === "ALL" && collections.some((c) => c.collection.key === "DEEDS" && c.uniqueCount > 0)
        ? "DEEDS"
        : null
  const rarityComplete = rarityCollection ? rarityStatus?.runs?.[rarityCollection]?.status === "complete" : false
  const showRarityPanel = rarityCollection && (filter !== "ALL" || !rarityComplete)

  return (
    <div className="flex flex-col gap-6">
      {unavailable.size > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-950/20 px-4 py-2 text-xs text-amber-200">
          <span className="text-pretty">
            Could not read {[...unavailable].map((k) => TOBYWORLD_NFT_COLLECTIONS[k].shortName).join(", ")} right now.
            Those counts are unknown, not zero.
          </span>
          <button type="button" onClick={() => mutate()} className="shrink-0 underline underline-offset-2">
            Retry
          </button>
        </div>
      )}

      {/* Collection seals: the signature element. Big numerals, thin rings. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {collections.map((c) => {
          const active = filter === c.collection.key
          const share = totalUnique > 0 ? c.uniqueCount / totalUnique : 0
          return (
            <button
              key={c.collection.key}
              type="button"
              onClick={() => setFilter(active ? "ALL" : c.collection.key)}
              aria-pressed={active}
              className={`vault-rise relative flex flex-col items-center gap-1 rounded-lg border p-3 transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7B61FF] ${
                active
                  ? "border-[#7B61FF] bg-[#7B61FF]/10 shadow-[0_0_24px_-8px_rgba(123,97,255,0.7)]"
                  : "border-[#7B61FF]/25 bg-[#001F3F] hover:border-[#7B61FF]/60"
              }`}
            >
              <Seal share={share} active={active} value={unavailable.has(c.collection.key) ? "?" : c.uniqueCount} />
              <div className="font-serif text-[11px] tracking-[0.18em] text-white sm:text-xs">
                {c.collection.shortName.toUpperCase()}
              </div>
              <div className="text-[10px] text-gray-500">
                {unavailable.has(c.collection.key)
                  ? "unavailable"
                  : c.collection.standard === "ERC-1155"
                    ? `${c.totalUnits.toLocaleString()} units`
                    : c.uniqueCount === 1
                      ? "1 token"
                      : `${c.uniqueCount} tokens`}
              </div>
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-gray-400">
          {filter === "ALL" ? (
            <>
              <span className="font-semibold text-white">{totalUnique}</span> artifacts across{" "}
              <span className="font-semibold text-white">{collections.filter((c) => c.uniqueCount > 0).length}</span>{" "}
              collections
              {addresses.length > 1 && !focus && (
                <>
                  {" "}
                  in <span className="font-semibold text-white">{addresses.length}</span> wallets
                </>
              )}
            </>
          ) : (
            <>
              Showing <span className="font-semibold text-white">{TOBYWORLD_NFT_COLLECTIONS[filter].name}</span>
              <button
                type="button"
                onClick={() => setFilter("ALL")}
                className="ml-2 text-[#7B61FF] underline-offset-2 hover:underline"
              >
                show all
              </button>
            </>
          )}
        </div>
        <div className="flex items-center gap-1">
          {hasRankable && (
            <button
              type="button"
              onClick={() => setSort((s) => (s === "id" ? "rarity" : "id"))}
              aria-pressed={sort === "rarity"}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] transition-colors ${
                sort === "rarity" ? "bg-[#7B61FF]/20 text-[#B7A9FF]" : "text-gray-400 hover:text-white"
              }`}
            >
              <ArrowDownWideNarrow className="h-3.5 w-3.5" aria-hidden="true" />
              {sort === "rarity" ? "Rarest first" : "Sort by rarity"}
            </button>
          )}
          <button
            type="button"
            onClick={() => mutate()}
            disabled={isValidating}
            aria-label="Refresh holdings"
            className="rounded p-1.5 text-gray-400 transition-colors hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isValidating ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {filter !== "ALL" && (
        <p className="-mt-3 text-xs italic leading-relaxed text-gray-500 text-pretty">
          {TOBYWORLD_NFT_COLLECTIONS[filter].tagline}
        </p>
      )}

      {showRarityPanel && <RarityIndexPanel collection={rarityCollection} onComplete={() => mutate()} />}

      {visible.length === 0 ? (
        <EmptyVault filter={filter} onOpenExternal={onOpenExternal} />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {visible.map((nft, i) => (
            <NftCard
              key={`${nft.collection}-${nft.tokenId}`}
              nft={nft}
              index={i}
              onSelect={setSelected}
              holderLabel={
                !focus && addresses.length > 1 && nft.holders.length === 1
                  ? walletNames[nft.holders[0].address]
                  : !focus && nft.holders.length > 1
                    ? `${nft.holders.length} wallets`
                    : undefined
              }
            />
          ))}
        </div>
      )}

      <NftDetailSheet
        nft={selected}
        walletNames={walletNames}
        onClose={() => setSelected(null)}
        onOpenExternal={onOpenExternal}
      />
    </div>
  )
}

/** A thin ring gauge around a large numeral. Share = fraction of total unique holdings. */
function Seal({ share, active, value }: { share: number; active: boolean; value: number | string }) {
  const r = 26
  const c = 2 * Math.PI * r
  const dash = Math.max(0, Math.min(1, share)) * c
  return (
    <div className="relative h-16 w-16">
      <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90" aria-hidden="true">
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(123,97,255,0.18)" strokeWidth="2" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke={active ? "#B7A9FF" : "#7B61FF"}
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center font-serif text-2xl tracking-wide text-white">
        {typeof value === "number" && value > 999 ? `${Math.floor(value / 1000)}k` : value}
      </div>
    </div>
  )
}

function EmptyVault({ filter, onOpenExternal }: { filter: Filter; onOpenExternal: (url: string) => void }) {
  const collection = filter === "ALL" ? null : TOBYWORLD_NFT_COLLECTIONS[filter]
  return (
    <div className="rounded-lg border border-dashed border-[#7B61FF]/30 p-8 text-center">
      <div className="font-serif text-lg tracking-wide text-white">
        {collection ? `No ${collection.shortName} yet` : "Your vault is empty"}
      </div>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-gray-400 text-pretty">
        {collection
          ? collection.tagline
          : "Lore, Taboshi Seeds, taboshi1, TABOSHI, and Land Deeds held by these wallets will be catalogued here."}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {(collection ? [collection] : Object.values(TOBYWORLD_NFT_COLLECTIONS)).map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => onOpenExternal(`https://opensea.io/assets/base/${c.address}`)}
            className="rounded border border-[#7B61FF]/40 px-3 py-1.5 text-xs text-white transition-colors hover:bg-[#7B61FF]/15"
          >
            Browse {c.shortName}
          </button>
        ))}
      </div>
    </div>
  )
}

function VaultSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading vault">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col items-center gap-2 rounded-lg border border-[#7B61FF]/15 bg-[#001F3F] p-3">
            <div className="h-16 w-16 animate-pulse rounded-full bg-[#7B61FF]/10" />
            <div className="h-3 w-14 animate-pulse rounded bg-[#7B61FF]/10" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="overflow-hidden rounded-lg border border-[#7B61FF]/15 bg-[#001F3F]">
            <div className="aspect-square animate-pulse bg-[#7B61FF]/10" />
            <div className="flex flex-col gap-2 p-3">
              <div className="h-3 w-3/4 animate-pulse rounded bg-[#7B61FF]/10" />
              <div className="h-2.5 w-1/2 animate-pulse rounded bg-[#7B61FF]/10" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
