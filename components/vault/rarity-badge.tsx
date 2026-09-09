import type { NftRarity, RarityTier } from "@/lib/tobyworld-nfts"

/**
 * Tier palette stays inside the vault's navy/purple system; only Mythic borrows
 * amber. Chips sit on top of bright island art, so they use a solid navy base
 * with a tier-coloured border rather than a translucent tint.
 */
export const TIER_STYLES: Record<RarityTier, { chip: string; text: string }> = {
  Mythic: { chip: "border-amber-300 bg-[#001F3F]/95", text: "text-amber-200" },
  Legendary: { chip: "border-[#B7A9FF] bg-[#001F3F]/95", text: "text-[#E4DEFF]" },
  Epic: { chip: "border-[#7B61FF] bg-[#001F3F]/95", text: "text-[#C9BEFF]" },
  Rare: { chip: "border-[#4F7CFF] bg-[#001F3F]/95", text: "text-[#A9C1FF]" },
  Common: { chip: "border-gray-500 bg-[#001F3F]/95", text: "text-gray-200" },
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
