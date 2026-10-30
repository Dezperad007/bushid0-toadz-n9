"use client"

import { useEffect, useMemo, useState } from "react"
import useSWR from "swr"
import { ArrowDownWideNarrow, RefreshCw } from "lucide-react"
import { NftCard } from "@/components/vault/nft-card"
import { NftDetailSheet } from "@/components/vault/nft-detail-sheet"
import { RarityIndexPanel, useRarityStatus } from "@/components/vault/rarity-index-panel"
import {
  COLLECTION_DISPLAY_ORDER,
  TOBYWORLD_NFT_COLLECTIONS,
  isSealedNft,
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

/**
 * Sealed / unrevealed Land Deeds and Lore are the keys that revealed each lore land; they carry no art or traits,
 * so this page leaves them out entirely, including every count and summary line.
 */
export function revealedCollections(collections: CollectionHoldings[]): CollectionHoldings[] {
  return collections.map((c) => {
    const items = c.items.filter((n) => !isSealedNft(n))
    return { ...c, items, uniqueCount: items.length, totalUnits: items.reduce((s, i) => s + i.balance, 0) }
  })
}

/**
 * Artifact counts per wallet plus a de-duplicated combined total ("ALL"). The server's per-wallet counts include
 * sealed tokens, and summing them double-counts an ERC-1155 id held in several wallets.
 */
export function walletArtifactCounts(collections: CollectionHoldings[]): Record<string, number> {
  const out: Record<string, number> = { ALL: 0 }
  for (const c of collections)
    for (const item of c.items) {
      out.ALL += 1
      for (const h of item.holders) if (h.balance > 0) out[h.address.toLowerCase()] = (out[h.address.toLowerCase()] ?? 0) + 1
    }
  return out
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
        const mine = item.holders.filter((h) => h.address.toLowerCase() === focus.toLowerCase())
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

  const collections = useMemo(() => {
    const scoped = data ? applyFocus(revealedCollections(data.collections), focus) : []
    const rank = (k: NftCollectionKey) => COLLECTION_DISPLAY_ORDER.indexOf(k)
    return [...scoped].sort((a, b) => rank(a.collection.key) - rank(b.collection.key))
  }, [data, focus])
  const totalUnits = collections.reduce((s, c) => s + c.totalUnits, 0)

  const { revealed } = useMemo(() => {
    const buckets = filter === "ALL" ? collections : collections.filter((c) => c.collection.key === filter)
    const items = buckets.flatMap((c) => c.items)
    const byRarity = (a: OwnedNft, b: OwnedNft) => {
      if (a.rarity && b.rarity) return a.rarity.rank - b.rarity.rank
      if (a.rarity) return -1
      if (b.rarity) return 1
      return 0
    }
    const byCollection = (a: OwnedNft, b: OwnedNft) =>
      COLLECTION_DISPLAY_ORDER.indexOf(a.collection) - COLLECTION_DISPLAY_ORDER.indexOf(b.collection)
    const revealedItems = items
    const ordered =
      sort === "rarity"
        ? [...revealedItems].sort(byRarity)
        : [...revealedItems].sort((a, b) => byCollection(a, b) || byRarity(a, b))
    return { revealed: ordered }
  }, [collections, filter, sort])
  const visible = revealed

  if (isLoading) return <VaultSkeleton />

  if (error) {
    return (
      <div className="rounded-lg border border-red-500/40 bg-red-950/20 p-5 text-center">
        <div className="font-serif tracking-wide text-red-300">The vault door is stuck.</div>
        <p className="mt-1 text-sm text-gray-400">{error.message}</p>
        <button
          type="button"
          onClick={() => mutate()}
          className="mt-3 rounded bg-[#1652F0] px-4 py-1.5 text-sm text-white hover:bg-[#2a66ff]"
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

      {/* Element tiles: what you hold in each collection, in plain numbers. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {collections.map((c, i) => (
          <HoldingTile
            key={c.collection.key}
            holdings={c}
            index={i}
            active={filter === c.collection.key}
            unavailable={unavailable.has(c.collection.key)}
            unitShare={totalUnits > 0 ? c.totalUnits / totalUnits : 0}
            onToggle={() => setFilter(filter === c.collection.key ? "ALL" : c.collection.key)}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-gray-400">
          {filter === "ALL" ? (
            <>
              <span className="font-semibold text-white">{visible.length}</span>{" "}
              {visible.length === 1 ? "artifact" : "artifacts"} across{" "}
              <span className="font-semibold text-white">{collections.filter((c) => c.uniqueCount > 0).length}</span>{" "}
              {collections.filter((c) => c.uniqueCount > 0).length === 1 ? "collection" : "collections"}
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
                className="ml-2 text-[#e0b23a] underline-offset-2 hover:underline"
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
                sort === "rarity" ? "bg-[#e0b23a]/20 text-[#fff1b8]" : "text-gray-400 hover:text-white"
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
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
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

const ELEMENT: Record<NftCollectionKey, { emblem: string; label: string }> = {
  DEEDS: { emblem: "⛩️", label: "land" },
  TABOSHI1: { emblem: "🍃", label: "leaf" },
  SEED: { emblem: "🌱", label: "seed" },
  LORE: { emblem: "📜", label: "lore" },
}

/** Counts up from 0 to `value` once (respects reduced motion). */
function useCountUp(value: number, ms = 900) {
  const [n, setN] = useState(value)
  useEffect(() => {
    if (typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setN(value)
      return
    }
    let raf = 0
    const start = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms)
      setN(Math.round(value * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return n
}

/**
 * One collection: emblem, the headline number (units for ERC-1155, tokens for ERC-721), a plain sub-line
 * (distinct ids, or best rarity rank), and a bar showing this collection's share of all units you hold.
 */
function HoldingTile({
  holdings: c,
  index,
  active,
  unavailable,
  unitShare,
  onToggle,
}: {
  holdings: CollectionHoldings
  index: number
  active: boolean
  unavailable: boolean
  unitShare: number
  onToggle: () => void
}) {
  const is1155 = c.collection.standard === "ERC-1155"
  const headline = is1155 ? c.totalUnits : c.uniqueCount
  const shown = useCountUp(unavailable ? 0 : headline)
  const best = c.items.reduce<OwnedNft["rarity"]>((b, n) => (n.rarity && (!b || n.rarity.rank < b.rank) ? n.rarity : b), null)
  const el = ELEMENT[c.collection.key]
  const empty = !unavailable && headline === 0
  const sub = unavailable
    ? "could not read"
    : empty
      ? "none held yet"
      : is1155
        ? `units · ${c.uniqueCount} ${c.uniqueCount === 1 ? "kind" : "kinds"}`
        : best
          ? `best rank #${best.rank.toLocaleString()} / ${best.outOf.toLocaleString()}`
          : headline === 1
            ? "token"
            : "tokens"
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      aria-label={`${c.collection.shortName}: ${unavailable ? "unavailable" : `${headline.toLocaleString()} ${is1155 ? "units" : "tokens"}`}. ${active ? "Showing only this collection." : "Filter to this collection."}`}
      style={{ animationDelay: `${index * 70}ms` }}
      className={`vault-rise group relative overflow-hidden rounded-xl border p-3 text-left transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e0b23a] ${
        active
          ? "border-[#e0b23a] bg-[linear-gradient(160deg,rgba(224,178,58,0.18),rgba(0,31,63,0.9))] shadow-[0_0_24px_-8px_rgba(224,178,58,0.7)]"
          : "border-[#1652F0]/30 bg-[linear-gradient(160deg,rgba(22,82,240,0.14),#001F3F)] hover:border-[#e0b23a]/60"
      } ${empty ? "opacity-60" : ""}`}
    >
      {!empty && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 -translate-x-full bg-[linear-gradient(110deg,transparent_30%,rgba(255,241,184,0.14)_50%,transparent_70%)] motion-safe:animate-[vault-shimmer_4.5s_ease-in-out_infinite]"
          style={{ animationDelay: `${index * 600}ms` }}
        />
      )}
      <div className="flex items-center justify-between">
        <span className="font-serif text-[10px] tracking-[0.2em] text-[#e0b23a] sm:text-[11px]">
          {c.collection.shortName.toUpperCase()}
        </span>
        <span aria-hidden className="text-lg leading-none">
          {el.emblem}
        </span>
      </div>
      <div className="mt-2 font-serif text-3xl leading-none tracking-wide text-white tabular-nums">
        {unavailable ? "?" : shown.toLocaleString()}
      </div>
      <div className="mt-1 truncate text-[10px] text-sky-100/60">{sub}</div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#1652F0]/20" aria-hidden>
        <div
          className="h-full rounded-full bg-[linear-gradient(90deg,#1652F0,#e0b23a)] transition-[width] duration-700"
          style={{ width: `${Math.round(unitShare * 100)}%` }}
        />
      </div>
      <div className="mt-1 text-[9px] text-gray-500">{Math.round(unitShare * 100)}% of your units</div>
    </button>
  )
}

function EmptyVault({ filter, onOpenExternal }: { filter: Filter; onOpenExternal: (url: string) => void }) {
  const collection = filter === "ALL" ? null : TOBYWORLD_NFT_COLLECTIONS[filter]
  return (
    <div className="rounded-lg border border-dashed border-[#1652F0]/30 p-8 text-center">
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
            className="rounded border border-[#e0b23a]/40 px-3 py-1.5 text-xs text-white transition-colors hover:bg-[#e0b23a]/15"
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
          <div key={i} className="flex flex-col items-center gap-2 rounded-lg border border-[#1652F0]/15 bg-[#001F3F] p-3">
            <div className="h-8 w-16 animate-pulse rounded bg-[#1652F0]/15" />
            <div className="h-3 w-14 animate-pulse rounded bg-[#1652F0]/15" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="overflow-hidden rounded-lg border border-[#1652F0]/15 bg-[#001F3F]">
            <div className="aspect-square animate-pulse bg-[#1652F0]/15" />
            <div className="flex flex-col gap-2 p-3">
              <div className="h-3 w-3/4 animate-pulse rounded bg-[#1652F0]/15" />
              <div className="h-2.5 w-1/2 animate-pulse rounded bg-[#1652F0]/15" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
