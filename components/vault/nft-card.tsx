"use client"

import { useState } from "react"
import { Layers } from "lucide-react"
import type { OwnedNft } from "@/lib/tobyworld-nfts"

interface NftCardProps {
  nft: OwnedNft
  index: number
  onSelect: (nft: OwnedNft) => void
}

export function NftCard({ nft, index, onSelect }: NftCardProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const showImage = nft.image && !imgFailed

  return (
    <button
      type="button"
      onClick={() => onSelect(nft)}
      className="vault-rise group relative flex flex-col overflow-hidden rounded-lg border border-[#7B61FF]/25 bg-[#001F3F] text-left transition-all duration-300 hover:-translate-y-1 hover:border-[#7B61FF] hover:shadow-[0_0_28px_-6px_rgba(123,97,255,0.55)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7B61FF]"
      style={{ animationDelay: `${Math.min(index, 18) * 45}ms` }}
      aria-label={`${nft.name}, ${nft.traits.length} traits`}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-[#00152b]">
        {showImage ? (
          <img
            src={nft.image!}
            alt={nft.name}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#7B61FF]/70">
            <span className="font-serif text-3xl tracking-wider">#{nft.tokenId.length > 6 ? nft.tokenId.slice(0, 6) : nft.tokenId}</span>
            <span className="text-[10px] uppercase tracking-[0.2em] text-gray-500">No image</span>
          </div>
        )}

        {nft.balance > 1 && (
          <div className="absolute right-2 top-2 flex items-center gap-1 rounded-full border border-[#7B61FF]/50 bg-[#001F3F]/90 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
            <Layers className="h-3 w-3 text-[#7B61FF]" aria-hidden="true" />
            <span>x{nft.balance.toLocaleString()}</span>
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#001F3F] to-transparent" />
      </div>

      <div className="flex flex-col gap-1 p-3">
        <div className="truncate font-serif text-sm tracking-wide text-white">{nft.name}</div>
        <div className="flex items-center justify-between text-[11px] text-gray-400">
          <span className="truncate">#{nft.tokenId.length > 10 ? `${nft.tokenId.slice(0, 8)}…` : nft.tokenId}</span>
          <span className="shrink-0 text-[#7B61FF]">
            {nft.traits.length} {nft.traits.length === 1 ? "trait" : "traits"}
          </span>
        </div>
      </div>
    </button>
  )
}
