"use client"

import { useState } from "react"
import useSWR from "swr"
import { Sparkles } from "lucide-react"
import type { IndexRun } from "@/lib/nft-rarity"
import { TOBYWORLD_NFT_COLLECTIONS, type NftCollectionKey } from "@/lib/tobyworld-nfts"

interface RarityStatus {
  runs: Partial<Record<NftCollectionKey, IndexRun | null>>
}

const fetcher = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok) throw new Error("Failed to load rarity status")
  return (await res.json()) as RarityStatus
}

export function useRarityStatus() {
  return useSWR("/api/nfts/rarity", fetcher, { revalidateOnFocus: false })
}

interface RarityIndexPanelProps {
  collection: NftCollectionKey
  /** Called when a run completes so holdings can be re-fetched with ranks attached. */
  onComplete?: () => void
}

/**
 * Shows whether the collection's rarity index exists and lets anyone build or
 * refresh it. Indexing is chunked server-side; this keeps poking the endpoint
 * until the run reports complete.
 */
export function RarityIndexPanel({ collection, onComplete }: RarityIndexPanelProps) {
  const { data, mutate } = useRarityStatus()
  const [building, setBuilding] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const run = data?.runs?.[collection] ?? null
  const meta = TOBYWORLD_NFT_COLLECTIONS[collection]

  async function build() {
    setBuilding(true)
    setFailed(null)
    try {
      // Up to ~20 minutes of work in 40s slices; each slice persists its progress.
      for (let i = 0; i < 30; i++) {
        const res = await fetch(`/api/nfts/rarity?collection=${collection}`, { method: "POST" })
        const json = await res.json()
        if (!res.ok) throw new Error(json?.error || "Indexing failed")
        const next = json.run as IndexRun
        await mutate((prev) => ({ runs: { ...(prev?.runs ?? {}), [collection]: next } }), { revalidate: false })
        if (next.status === "complete") {
          onComplete?.()
          break
        }
        if (next.status === "error") throw new Error(next.error || "Indexing failed")
      }
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "Indexing failed")
    } finally {
      setBuilding(false)
    }
  }

  const progress = run && run.totalSupply > 0 ? Math.min(1, run.indexedCount / run.totalSupply) : 0
  const complete = run?.status === "complete"
  const stale = complete && Date.now() - new Date(run!.updatedAt).getTime() > 6 * 60 * 60 * 1000

  return (
    <div className="flex flex-col gap-2 rounded-sm border border-[#e0b23a]/25 bg-[#000d1a]/85 px-4 py-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-gray-300">
          <Sparkles className="h-3.5 w-3.5 text-[#e0b23a]" aria-hidden="true" />
          <span className="font-serif tracking-[0.15em] text-[#fff1b8]">RARITY INDEX</span>
          <span className="text-gray-500">{meta.shortName}</span>
        </div>
        {complete ? (
          <span className="text-gray-400">
            <span className="text-white">{run!.revealedCount.toLocaleString()}</span> revealed of{" "}
            <span className="text-white">{run!.totalSupply.toLocaleString()}</span> minted
          </span>
        ) : run?.status === "running" || building ? (
          <span className="text-gray-400">
            {run ? `${run.indexedCount.toLocaleString()} / ${run.totalSupply.toLocaleString()}` : "starting…"}
          </span>
        ) : (
          <span className="text-gray-500">not built yet</span>
        )}
      </div>

      {(building || run?.status === "running") && (
        <div
          className="h-1 w-full overflow-hidden rounded-full bg-[#e0b23a]/15"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <div className="h-full bg-[#e0b23a] transition-all duration-500" style={{ width: `${progress * 100}%` }} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-gray-500 text-pretty">
          {complete
            ? "Ranks compare every revealed token's traits across the whole collection."
            : "Catalog every token's traits to rank your holdings against the collection."}
        </p>
        {(!complete || stale) && (
          <button
            type="button"
            onClick={build}
            disabled={building}
            className="rounded bg-[#e0b23a] px-3 py-1 text-[#001F3F] transition-colors hover:bg-[#f0c75a] disabled:opacity-60"
          >
            {building ? "Indexing…" : complete ? "Refresh index" : "Build index"}
          </button>
        )}
      </div>
      {failed && (
        <p role="alert" className="text-amber-300">
          {failed}
        </p>
      )}
    </div>
  )
}
