"use client"

import type { MouseEvent } from "react"
import { Globe } from "lucide-react"

export const COMMUNITY_HOME_URL = "https://bushidotoadz7.xyz/"

type CommunityHomeChipProps = {
  /** True inside a Farcaster or Base mini app, where window.open is unreliable. */
  inMiniApp?: boolean
  /** sdk.actions.openUrl from the mini app SDK. Ignored outside that context. */
  openUrl?: (url: string) => void | Promise<void>
}

/**
 * Gold-on-navy chip that opens the bushidø toadz7 community site.
 * Mini apps use sdk.actions.openUrl; browsers and the PWA use a normal new-tab link.
 */
export function CommunityHomeChip({ inMiniApp = false, openUrl }: CommunityHomeChipProps) {
  const handleClick = async (event: MouseEvent<HTMLAnchorElement>) => {
    if (!inMiniApp || typeof openUrl !== "function") return
    event.preventDefault()
    try {
      await openUrl(COMMUNITY_HOME_URL)
    } catch (error) {
      console.error("Failed to open community home:", error)
      window.open(COMMUNITY_HOME_URL, "_blank", "noopener,noreferrer")
    }
  }

  return (
    <a
      href={COMMUNITY_HOME_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={handleClick}
      aria-label="Community site (opens bushidotoadz7.xyz)"
      title="Community site"
      className="relative inline-flex min-h-11 items-center justify-center gap-1 rounded-full border border-[#e0b23a]/60 bg-[#001F3F]/80 px-2.5 text-[#e0b23a] backdrop-blur-md transition-colors hover:border-[#e0b23a] hover:bg-[#e0b23a]/10 hover:text-[#ffe9a8]"
    >
      <Globe className="h-4 w-4" aria-hidden />
      <span className="hidden text-[10px] font-medium tracking-wide sm:inline">Community</span>
    </a>
  )
}
