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
  // Lore is not shown on this page at all: no tile, no counts, no filter.
  return collections.filter((c) => c.collection.key !== "LORE").map((c) => {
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
    filter === "DEEDS"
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

      {/* Collection tiles: what you hold in each collection, in plain numbers. */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {collections.map((c, i) => (
          <HoldingTile
            key={c.collection.key}
            holdings={c}
            index={i}
            active={filter === c.collection.key}
            unavailable={unavailable.has(c.collection.key)}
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

/** Thin gold line glyphs, one per collection. */
function CollectionGlyph({ k, className = "" }: { k: NftCollectionKey; className?: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1, strokeLinecap: "round" as const, strokeLinejoin: "round" as const }
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className} {...common}>
      <circle cx="16" cy="16" r="15" strokeOpacity="0.35" />
      {k === "DEEDS" && (
        <>
          <path d="M6 10.5c3 .8 6.7 1.2 10 1.2s7-.4 10-1.2" />
          <path d="M8 14h16" />
          <path d="M10.5 11.5V25M21.5 11.5V25" />
          <path d="M16 11.7V14" />
        </>
      )}
      {k === "TABOSHI1" && (
        <>
          <path d="M16 26C9 20 9 11 16 6c7 5 7 14 0 20Z" />
          <path d="M16 26V9" />
          <path d="M16 16l-3-2.5M16 20l3-2.5" />
        </>
      )}
      {k === "SEED" && (
        <>
          <path d="M16 24c-3.5-2.5-3.5-9 0-13 3.5 4 3.5 10.5 0 13Z" />
          <path d="M16 24c-5 0-8.5-3.5-9.5-8 4 0 7.5 2 9.5 8Z" />
          <path d="M16 24c5 0 8.5-3.5 9.5-8-4 0-7.5 2-9.5 8Z" />
        </>
      )}
      {k === "LORE" && (
        <>
          <path d="M10 8h11a2 2 0 0 1 2 2v14" />
          <path d="M10 8a2 2 0 0 0-2 2v1h4" />
          <path d="M10 8a2 2 0 0 1 2 2v14a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-1H14" />
          <path d="M15 13h5M15 16.5h5M15 20h3" />
        </>
      )}
    </svg>
  )
}

/** Four thin corner ornaments for a gold hairline frame. */
export function CornerOrnaments({ className = "" }: { className?: string }) {
  const c = "absolute h-2.5 w-2.5 border-[#e0b23a]/70"
  return (
    <span aria-hidden className={`pointer-events-none absolute inset-1 ${className}`}>
      <span className={`${c} left-0 top-0 border-l border-t`} />
      <span className={`${c} right-0 top-0 border-r border-t`} />
      <span className={`${c} bottom-0 left-0 border-b border-l`} />
      <span className={`${c} bottom-0 right-0 border-b border-r`} />
    </span>
  )
}

const KANJI: Record<NftCollectionKey, string> = { DEEDS: "地", TABOSHI1: "葉", SEED: "種", LORE: "巻" }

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

/** One collection: line glyph, the headline number on a soft halo, and a plain sub-line. */
function HoldingTile({
  holdings: c,
  index,
  active,
  unavailable,
  onToggle,
}: {
  holdings: CollectionHoldings
  index: number
  active: boolean
  unavailable: boolean
  onToggle: () => void
}) {
  const is1155 = c.collection.standard === "ERC-1155"
  const headline = is1155 ? c.totalUnits : c.uniqueCount
  const shown = useCountUp(unavailable ? 0 : headline)
  const best = c.items.reduce<OwnedNft["rarity"]>((b, n) => (n.rarity && (!b || n.rarity.rank < b.rank) ? n.rarity : b), null)
  const empty = !unavailable && headline === 0
  const sub = unavailable
    ? "Unreadable"
    : empty
      ? "Not yet held"
      : is1155
        ? `${c.uniqueCount} ${c.uniqueCount === 1 ? "form" : "forms"}`
        : best
          ? `Rank #${best.rank.toLocaleString()}`
          : headline === 1
            ? "Token"
            : "Tokens"
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      aria-label={`${c.collection.shortName}: ${unavailable ? "unavailable" : `${headline.toLocaleString()} ${is1155 ? "units" : "tokens"}`}. ${active ? "Showing only this collection." : "Filter to this collection."}`}
      style={{ animationDelay: `${index * 90}ms` }}
      className={`vault-rise group relative isolate overflow-hidden rounded-sm border px-1.5 pb-4 pt-3 text-center sm:px-3 transition-all duration-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e0b23a] ${
        active
          ? "border-[#e0b23a]/80 bg-[radial-gradient(ellipse_at_50%_45%,rgba(224,178,58,0.16),rgba(0,13,26,0.95)_70%)] shadow-[0_0_30px_-12px_rgba(224,178,58,0.8)]"
          : "border-[#e0b23a]/25 bg-[radial-gradient(ellipse_at_50%_45%,rgba(22,82,240,0.16),rgba(0,13,26,0.95)_70%)] hover:border-[#e0b23a]/55"
      } ${empty ? "opacity-55" : ""}`}
    >
      <CornerOrnaments />
      <span
        aria-hidden
        lang="ja"
        className="pointer-events-none absolute -right-1 -top-3 -z-10 select-none text-6xl text-[#e0b23a]/[0.06] [font-family:var(--font-kanji),serif]"
      >
        {KANJI[c.collection.key]}
      </span>
      {!empty && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-[58%] -z-10 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(224,178,58,0.22),transparent_70%)] motion-safe:animate-[vault-halo_6s_ease-in-out_infinite]"
          style={{ animationDelay: `${index * 1.2}s` }}
        />
      )}
      <CollectionGlyph k={c.collection.key} className="mx-auto h-7 w-7 text-[#e0b23a]/85" />
      <div className="mt-2 truncate font-serif text-[9px] uppercase tracking-[0.2em] sm:text-[10px] sm:tracking-[0.35em] text-[#e0b23a]/90">
        {c.collection.shortName}
      </div>
      <div className="mx-auto my-2 h-px w-10 bg-gradient-to-r from-transparent via-[#e0b23a]/60 to-transparent" />
      <div className="whitespace-nowrap font-serif text-[clamp(1.05rem,6.2vw,1.875rem)] font-light leading-none tracking-[0.02em] sm:tracking-[0.06em] text-[#fff1b8] tabular-nums [text-shadow:0_0_18px_rgba(224,178,58,0.35)]">
        {unavailable ? "—" : shown.toLocaleString()}
      </div>
      <div className="mt-2 truncate text-[9px] uppercase tracking-[0.12em] text-sky-100/45 sm:text-[10px] sm:tracking-[0.2em]">{sub}</div>
    </button>
  )
}

function EmptyVault({ filter, onOpenExternal }: { filter: Filter; onOpenExternal: (url: string) => void }) {
  const collection = filter === "ALL" ? null : TOBYWORLD_NFT_COLLECTIONS[filter]
  return (
    <div className="relative rounded-sm border border-[#e0b23a]/25 bg-[radial-gradient(ellipse_at_top,rgba(22,82,240,0.12),transparent_70%)] p-8 text-center">
      <CornerOrnaments />
      <div className="font-serif text-lg uppercase tracking-[0.3em] text-[#fff1b8]">
        {collection ? `No ${collection.shortName} held` : "The vault is still"}
      </div>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-gray-400 text-pretty">
        {collection
          ? collection.tagline
          : "Land Deeds, Taboshi and Seeds held by these wallets are kept here."}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {(collection ? [collection] : Object.values(TOBYWORLD_NFT_COLLECTIONS).filter((c) => c.key !== "LORE")).map((c) => (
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
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col items-center gap-2 rounded-sm border border-[#e0b23a]/15 bg-[#000d1a] p-3">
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
