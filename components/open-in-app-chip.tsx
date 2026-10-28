"use client"

import { useState } from "react"
import { ChevronDown, ExternalLink } from "lucide-react"

const APP_DOMAIN = "toadtracker.vercel.app"

// go.cb-w.com is a universal link: opens Base App's in-app browser when installed,
// otherwise its store listing. The raw cbwallet:// scheme fails silently on iOS.
const BASE_APP_URL = `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(`https://${APP_DOMAIN}`)}`
// farcaster.xyz is the current domain; warpcast.com only 301s here.
const FARCASTER_URL = `https://farcaster.xyz/~/frames/launch?domain=${APP_DOMAIN}`

/**
 * Small, out-of-the-way alternative to the old full-width banner. The app works in a
 * plain mobile browser now, so opening in Base App / Farcaster is an option, not a nudge.
 */
export function OpenInAppChip() {
  const [open, setOpen] = useState(false)

  return (
    <div
      className="fixed left-3 z-30 flex flex-col items-start gap-1"
      style={{ top: "max(0.75rem, env(safe-area-inset-top))" }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="open-in-app-menu"
        className="flex h-8 items-center gap-1 rounded-full border border-white/15 bg-black/50 px-2.5 text-[11px] font-medium text-blue-100 backdrop-blur-sm transition-colors hover:bg-black/70"
      >
        <ExternalLink className="h-3 w-3" aria-hidden />
        Open in app
        <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>

      {open && (
        <div
          id="open-in-app-menu"
          className="flex flex-col overflow-hidden rounded-lg border border-white/15 bg-zinc-950/95 text-xs shadow-xl backdrop-blur-sm"
        >
          <a href={BASE_APP_URL} className="flex items-center gap-2 px-3 py-2 text-blue-200 transition-colors hover:bg-blue-600/20">
            <span className="h-2 w-2 rounded-full bg-blue-500" aria-hidden />
            Base App
          </a>
          <a
            href={FARCASTER_URL}
            className="flex items-center gap-2 border-t border-white/10 px-3 py-2 text-purple-200 transition-colors hover:bg-purple-600/20"
          >
            <span className="h-2 w-2 rounded-full bg-purple-500" aria-hidden />
            Farcaster
          </a>
        </div>
      )}
    </div>
  )
}
