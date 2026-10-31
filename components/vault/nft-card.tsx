"use client"

import { useState } from "react"
import { Layers, Lock, Play } from "lucide-react"
import { RarityBadge } from "@/components/vault/rarity-badge"
import type { OwnedNft } from "@/lib/tobyworld-nfts"

interface NftCardProps {
  nft: OwnedNft
  index: number
  onSelect: (nft: OwnedNft) => void
  /** Which wallet holds this, shown only when several wallets are combined. */
  holderLabel?: string
  /** Unrevealed token: rendered muted with a seal mark so it never competes with revealed art. */
  sealed?: boolean
}

export function NftCard({ nft, index, onSelect, holderLabel, sealed = false }: NftCardProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const showImage = nft.image && !imgFailed

  return (
    <button
      type="button"
      onClick={() => onSelect(nft)}
      className={`vault-rise group relative flex flex-col overflow-hidden rounded-sm border text-left transition-all duration-300 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e0b23a] ${
        sealed
          ? "border-[#1652F0]/15 bg-[#001a33] hover:border-[#e0b23a]/50"
          : "border-[#e0b23a]/30 bg-[#000d1a] hover:border-[#e0b23a]/80 hover:shadow-[0_0_30px_-10px_rgba(224,178,58,0.6)]"
      }`}
      style={{ animationDelay: `${Math.min(index, 18) * 45}ms` }}
      aria-label={`${nft.name}${sealed ? ", sealed" : ""}, ${nft.traits.length} traits${nft.rarity ? `, rarity rank ${nft.rarity.rank} of ${nft.rarity.outOf}` : ""}`}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-[#00152b]">
        {showImage ? (
          <img
            src={nft.image!}
            alt={nft.name}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className={`h-full w-full object-cover transition-transform duration-500 group-hover:scale-105 ${
              sealed ? "opacity-60 saturate-50 group-hover:opacity-90 group-hover:saturate-100" : ""
            }`}
          />
        ) : sealed ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#e0b23a]/60">
            <Lock className="h-7 w-7" aria-hidden="true" />
            <span className="text-[10px] uppercase tracking-[0.2em] text-gray-500">Sealed</span>
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#e0b23a]/70">
            <span className="font-serif text-3xl tracking-wider">
              #{nft.tokenId.length > 6 ? nft.tokenId.slice(0, 6) : nft.tokenId}
            </span>
            <span className="text-[10px] uppercase tracking-[0.2em] text-gray-500">No image</span>
          </div>
        )}

        {nft.rarity && !sealed && (
          <div className="absolute left-2 top-2">
            <RarityBadge rarity={nft.rarity} />
          </div>
        )}

        {sealed && (
          <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full border border-[#e0b23a]/40 bg-[#001F3F]/90 px-2 py-0.5 text-[10px] uppercase tracking-wider text-[#fff1b8] backdrop-blur">
            <Lock className="h-2.5 w-2.5" aria-hidden="true" />
            Sealed
          </div>
        )}

        {nft.balance > 1 && (
          <div className="absolute right-2 top-2 flex items-center gap-1 rounded-sm border border-[#e0b23a]/60 bg-[#000d1a]/90 px-2 py-0.5 text-[11px] tracking-wider text-[#fff1b8] backdrop-blur">
            <Layers className="h-3 w-3 text-[#e0b23a]" aria-hidden="true" />
            <span>x{nft.balance.toLocaleString()}</span>
          </div>
        )}

        {nft.animationUrl && (
          <div
            className="absolute bottom-2 right-2 flex h-6 w-6 items-center justify-center rounded-full border border-[#e0b23a]/50 bg-[#000d1a]/90 text-[#fff1b8] backdrop-blur"
            title="Has animation"
          >
            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#000d1a] to-transparent" />
      </div>

      <div className="flex flex-col gap-1 border-t border-[#e0b23a]/20 p-3">
        {/* Sans, not Cinzel: the serif has no lowercase glyphs and would flatten "taboshi1" into "TABOSHI1". */}
        <div className="truncate font-serif text-sm tracking-[0.12em] text-[#fff1b8]">{nft.name}</div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-gray-400">
          <span className="shrink-0">#{nft.tokenId.length > 10 ? `${nft.tokenId.slice(0, 8)}…` : nft.tokenId}</span>
          <span className="shrink-0 text-[#e0b23a]">
            {nft.rarity
              ? `#${nft.rarity.rank}/${nft.rarity.outOf}`
              : `${nft.traits.length} ${nft.traits.length === 1 ? "trait" : "traits"}`}
          </span>
        </div>
        {holderLabel && (
          <div className="truncate text-[10px] uppercase tracking-wider text-gray-500" title={holderLabel}>
            {holderLabel}
          </div>
        )}
      </div>
    </button>
  )
}
