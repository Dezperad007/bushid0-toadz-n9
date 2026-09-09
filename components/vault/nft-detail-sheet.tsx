"use client"

import { useState } from "react"
import { ExternalLink, Layers, Wallet } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { RarityBadge, TIER_STYLES } from "@/components/vault/rarity-badge"
import { shortAddress } from "@/components/vault/wallet-manager"
import { TOBYWORLD_NFT_COLLECTIONS, type NftTrait, type OwnedNft } from "@/lib/tobyworld-nfts"

interface NftDetailSheetProps {
  nft: OwnedNft | null
  walletNames: Record<string, string>
  onClose: () => void
  onOpenExternal: (url: string) => void
}

/** Rarest trait first when frequencies are known; otherwise keep metadata order. */
function sortTraits(traits: NftTrait[]): NftTrait[] {
  if (!traits.some((t) => t.pct !== undefined)) return traits
  return [...traits].sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101))
}

export function NftDetailSheet({ nft, walletNames, onClose, onOpenExternal }: NftDetailSheetProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const collection = nft ? TOBYWORLD_NFT_COLLECTIONS[nft.collection] : null
  const basescanUrl = nft && collection ? `https://basescan.org/nft/${collection.address}/${nft.tokenId}` : null
  const openseaUrl = nft && collection ? `https://opensea.io/assets/base/${collection.address}/${nft.tokenId}` : null
  const zoraUrl = nft && collection ? `https://zora.co/collect/base:${collection.address}/${nft.tokenId}` : null
  const traits = nft ? sortTraits(nft.traits) : []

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
              <SheetTitle className="font-sans text-2xl font-bold tracking-wide text-white text-balance">{nft.name}</SheetTitle>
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
              <div className="flex w-full shrink-0 flex-col gap-3 sm:w-64">
                <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-[#7B61FF]/30 bg-[#00152b]">
                  {nft.animationUrl ? (
                    <video
                      src={nft.animationUrl}
                      poster={nft.image ?? undefined}
                      autoPlay
                      loop
                      muted
                      playsInline
                      controls
                      className="h-full w-full object-cover"
                      aria-label={`${nft.name} animation`}
                    />
                  ) : nft.image && !imgFailed ? (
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

                {nft.rarity && (
                  <div
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 ${TIER_STYLES[nft.rarity.tier].chip}`}
                  >
                    <div>
                      <div className="text-[10px] uppercase tracking-[0.2em] text-gray-400">Rarity rank</div>
                      <div className="font-serif text-xl tracking-wide text-white">
                        #{nft.rarity.rank}
                        <span className="text-sm text-gray-400"> / {nft.rarity.outOf.toLocaleString()}</span>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <RarityBadge rarity={nft.rarity} compact />
                      <div className="text-[10px] text-gray-400">score {nft.rarity.score.toLocaleString()}</div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-4">
                {nft.description && (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-gray-300 text-pretty">
                    {nft.description}
                  </p>
                )}

                <div>
                  <div className="mb-2 flex items-baseline justify-between">
                    <h4 className="font-serif text-sm tracking-[0.2em] text-[#7B61FF]">TRAITS</h4>
                    <span className="text-[11px] text-gray-500">
                      {traits.length}
                      {traits.some((t) => t.pct !== undefined) && " · % of revealed"}
                    </span>
                  </div>
                  {traits.length === 0 ? (
                    <div className="rounded border border-dashed border-gray-700 p-3 text-xs text-gray-500">
                      {nft.standard === "ERC-721" && /sealed/i.test(nft.name)
                        ? "Still sealed. Traits appear once this token is revealed."
                        : "This token publishes no traits."}
                    </div>
                  ) : (
                    <dl className="grid grid-cols-2 gap-2">
                      {traits.map((t, i) => (
                        <TraitTile key={`${t.traitType}-${i}`} trait={t} index={i} />
                      ))}
                    </dl>
                  )}
                </div>

                {nft.holders.length > 0 && (
                  <div>
                    <h4 className="mb-2 flex items-center gap-1.5 font-serif text-sm tracking-[0.2em] text-[#7B61FF]">
                      <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                      HELD IN
                    </h4>
                    <ul className="flex flex-wrap gap-2" role="list">
                      {nft.holders.map((h) => (
                        <li
                          key={h.address}
                          className="inline-flex items-center gap-2 rounded-full border border-[#7B61FF]/30 bg-[#001F3F] py-1 pl-3 pr-2 text-xs"
                        >
                          <span className={walletNames[h.address] ? "" : "font-mono"}>
                            {walletNames[h.address] ?? shortAddress(h.address)}
                          </span>
                          {nft.standard === "ERC-1155" && (
                            <span className="rounded-full bg-[#7B61FF]/15 px-1.5 text-[10px] leading-4 text-[#B7A9FF]">
                              x{h.balance.toLocaleString()}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-[#7B61FF]/20 pt-4">
              {basescanUrl && <ExternalButton label="BaseScan" onClick={() => onOpenExternal(basescanUrl)} />}
              {openseaUrl && <ExternalButton label="OpenSea" onClick={() => onOpenExternal(openseaUrl)} />}
              {zoraUrl && nft.standard === "ERC-1155" && (
                <ExternalButton label="Zora" onClick={() => onOpenExternal(zoraUrl)} />
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

function TraitTile({ trait, index }: { trait: NftTrait; index: number }) {
  const hasStats = trait.pct !== undefined
  const rare = hasStats && trait.pct! <= 5
  return (
    <div
      className={`vault-rise relative overflow-hidden rounded border bg-[#001F3F] px-3 py-2 ${
        rare ? "border-[#B7A9FF]/60" : "border-[#7B61FF]/20"
      }`}
      style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}
    >
      {hasStats && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 bg-[#7B61FF]/10"
          style={{ width: `${Math.min(100, trait.pct!)}%` }}
          aria-hidden="true"
        />
      )}
      <dt className="relative truncate text-[10px] uppercase tracking-wider text-gray-500">{trait.traitType}</dt>
      <dd className="relative flex items-baseline justify-between gap-2">
        <span className="truncate text-sm font-medium text-white" title={trait.value}>
          {trait.value}
        </span>
        {hasStats && (
          <span
            className={`shrink-0 font-mono text-[10px] ${rare ? "text-[#D9D2FF]" : "text-gray-400"}`}
            title={`${trait.count} of the revealed tokens share this`}
          >
            {trait.pct! < 1 ? "<1" : trait.pct!.toFixed(trait.pct! < 10 ? 1 : 0)}%
          </span>
        )}
      </dd>
    </div>
  )
}

function ExternalButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded border border-[#7B61FF]/40 px-3 py-1.5 text-xs text-white transition-colors hover:bg-[#7B61FF]/15"
    >
      {label} <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </button>
  )
}
