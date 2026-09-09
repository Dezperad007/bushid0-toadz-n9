import type { NftRarity } from "@/lib/tobyworld-nfts"

/**
 * OpenSea-style rank chip: just the position in the collection, no tier words.
 * Solid navy base so it stays legible over bright island art.
 */
export function RarityBadge({ rarity, compact = false }: { rarity: NftRarity; compact?: boolean }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-[#7B61FF] bg-[#001F3F]/95 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[#D9D2FF] backdrop-blur"
      title={`Rarity rank ${rarity.rank.toLocaleString()} of ${rarity.outOf.toLocaleString()}`}
    >
      <span className="uppercase">Rank</span>
      <span className="font-mono normal-case tracking-normal text-white">#{rarity.rank.toLocaleString()}</span>
      {!compact && <span className="font-mono normal-case tracking-normal opacity-70">/ {rarity.outOf.toLocaleString()}</span>}
    </span>
  )
}
