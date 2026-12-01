"use client"

import type { MouseEvent } from "react"
import { Home } from "lucide-react"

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
      aria-label="Open Bushidø Toadz7 community home"
      className="relative inline-flex h-8 items-center gap-1.5 rounded-full before:pointer-events-none before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] border border-[#e0b23a]/60 bg-[#001F3F]/80 px-2.5 text-[11px] font-medium text-[#e0b23a] backdrop-blur-md transition-colors hover:border-[#e0b23a] hover:bg-[#e0b23a]/10 hover:text-[#ffe9a8]"
    >
      <Home className="h-3.5 w-3.5" aria-hidden />
      Home
    </a>
  )
}
