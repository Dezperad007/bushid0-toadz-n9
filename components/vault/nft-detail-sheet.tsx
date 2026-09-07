"use client"

import { useState } from "react"
import { ExternalLink, Layers } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { TOBYWORLD_NFT_COLLECTIONS, type OwnedNft } from "@/lib/tobyworld-nfts"

interface NftDetailSheetProps {
  nft: OwnedNft | null
  onClose: () => void
  onOpenExternal: (url: string) => void
}

export function NftDetailSheet({ nft, onClose, onOpenExternal }: NftDetailSheetProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const collection = nft ? TOBYWORLD_NFT_COLLECTIONS[nft.collection] : null
  const basescanUrl = nft && collection ? `https://basescan.org/nft/${collection.address}/${nft.tokenId}` : null
  const openseaUrl = nft && collection ? `https://opensea.io/assets/base/${collection.address}/${nft.tokenId}` : null

  return (
    <Sheet open={!!nft} onOpenChange={(open: boolean) => !open && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto border-t border-[#7B61FF]/40 bg-[#001427] p-0 text-white"
      >
        {nft && collection && (
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-5 pb-8">
            <SheetHeader className="p-0 text-left">
              <div className="text-[10px] uppercase tracking-[0.25em] text-[#7B61FF]">{collection.name}</div>
              <SheetTitle className="font-serif text-2xl tracking-wide text-white text-balance">{nft.name}</SheetTitle>
              <SheetDescription className="text-gray-400">
                {collection.standard} · Token #{nft.tokenId}
                {nft.balance > 1 && (
                  <span className="ml-2 inline-flex items-center gap-1 text-white">
                    <Layers className="h-3 w-3 text-[#7B61FF]" aria-hidden="true" />
                    x{nft.balance.toLocaleString()} held
                  </span>
                )}
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-col gap-5 sm:flex-row">
              <div className="relative aspect-square w-full shrink-0 overflow-hidden rounded-lg border border-[#7B61FF]/30 bg-[#00152b] sm:w-64">
                {nft.image && !imgFailed ? (
                  <img
                    src={nft.image}
                    alt={nft.name}
                    onError={() => setImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-serif text-4xl text-[#7B61FF]/60">
                    #{nft.tokenId.slice(0, 6)}
                  </div>
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-4">
                {nft.description && (
                  <p className="text-sm leading-relaxed text-gray-300 text-pretty">{nft.description}</p>
                )}

                <div>
                  <div className="mb-2 flex items-baseline justify-between">
                    <h4 className="font-serif text-sm tracking-[0.2em] text-[#7B61FF]">TRAITS</h4>
                    <span className="text-[11px] text-gray-500">{nft.traits.length}</span>
                  </div>
                  {nft.traits.length === 0 ? (
                    <div className="rounded border border-dashed border-gray-700 p-3 text-xs text-gray-500">
                      This token has no on-chain traits.
                    </div>
                  ) : (
                    <dl className="grid grid-cols-2 gap-2">
                      {nft.traits.map((t, i) => (
                        <div
                          key={`${t.traitType}-${i}`}
                          className="vault-rise rounded border border-[#7B61FF]/20 bg-[#001F3F] px-3 py-2"
                          style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
                        >
                          <dt className="truncate text-[10px] uppercase tracking-wider text-gray-500">{t.traitType}</dt>
                          <dd className="truncate text-sm font-medium text-white" title={t.value}>
                            {t.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-[#7B61FF]/20 pt-4">
              {basescanUrl && (
                <button
                  type="button"
                  onClick={() => onOpenExternal(basescanUrl)}
                  className="inline-flex items-center gap-1.5 rounded border border-[#7B61FF]/40 px-3 py-1.5 text-xs text-white transition-colors hover:bg-[#7B61FF]/15"
                >
                  BaseScan <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
              {openseaUrl && (
                <button
                  type="button"
                  onClick={() => onOpenExternal(openseaUrl)}
                  className="inline-flex items-center gap-1.5 rounded border border-[#7B61FF]/40 px-3 py-1.5 text-xs text-white transition-colors hover:bg-[#7B61FF]/15"
                >
                  OpenSea <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
