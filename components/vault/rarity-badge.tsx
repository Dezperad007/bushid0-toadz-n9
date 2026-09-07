import type { NftRarity, RarityTier } from "@/lib/tobyworld-nfts"

/** Tier palette stays inside the vault's navy/purple system; only Mythic borrows amber. */
export const TIER_STYLES: Record<RarityTier, { chip: string; text: string }> = {
  Mythic: { chip: "border-amber-300/70 bg-amber-300/15", text: "text-amber-200" },
  Legendary: { chip: "border-[#B7A9FF]/70 bg-[#B7A9FF]/15", text: "text-[#D9D2FF]" },
  Epic: { chip: "border-[#7B61FF]/70 bg-[#7B61FF]/20", text: "text-[#B7A9FF]" },
  Rare: { chip: "border-[#1652F0]/70 bg-[#1652F0]/20", text: "text-[#8FB0FF]" },
  Common: { chip: "border-gray-500/50 bg-gray-700/40", text: "text-gray-300" },
}

export function RarityBadge({ rarity, compact = false }: { rarity: NftRarity; compact?: boolean }) {
  const style = TIER_STYLES[rarity.tier]
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider backdrop-blur ${style.chip} ${style.text}`}
      title={`Rank ${rarity.rank} of ${rarity.outOf} revealed`}
    >
      {rarity.tier}
      {!compact && <span className="font-mono normal-case tracking-normal opacity-80">#{rarity.rank}</span>}
    </span>
  )
}
