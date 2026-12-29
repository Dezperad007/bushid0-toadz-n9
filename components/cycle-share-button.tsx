"use client"

import { cycleXIntentUrl } from "@/lib/cycle-share"
import type { CycleShareArtVariant, CycleShareEvent } from "@/lib/tournament-cycles"

export function CycleShareButton({
  cycleNumber,
  event,
  art,
  className = "",
}: {
  cycleNumber: number
  event: CycleShareEvent
  art?: CycleShareArtVariant
  className?: string
}) {
  const openShare = () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://bushidotoadz.world"
    window.open(cycleXIntentUrl(cycleNumber, event, origin, art), "_blank", "noopener,noreferrer")
  }

  return (
    <button
      type="button"
      onClick={openShare}
      className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-[#e0b23a] bg-[#e0b23a] px-4 text-sm font-semibold text-[#001F3F] hover:bg-[#f0c75a] ${className}`}
    >
      Share on X
    </button>
  )
}
