"use client"

import { useState } from "react"
import { ChevronDown, ExternalLink } from "lucide-react"

import { PRIMARY_URL, PRIMARY_HOST } from "@/lib/app-domains"

const APP_DOMAIN = PRIMARY_HOST

// Coinbase Wallet (briefly branded "Base App"). Always target the canonical domain + current
// path, never window.location.origin, so taps from the old *.vercel.app hosts land on the new one.
function canonicalTarget(): string {
  if (typeof window === "undefined") return `${PRIMARY_URL}/`
  return `${PRIMARY_URL}${window.location.pathname}${window.location.search}`
}
function universalLink(target: string): string {
  return `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(target)}`
}
// iOS: the universal link works.
// Android: the old flow fired cbwallet://miniapp and, if the page was still "visible" after
// 1.6s, navigated to go.cb-w.com. Chrome often keeps the page visible while it shows its
// external-app prompt (or while the app cold-starts), so the timer fired and go.cb-w.com sent
// the user to the Play Store, even with the app installed. The Coinbase Wallet app (package
// org.toshi) registers cbwallet://dapp?url= (the documented host; "miniapp" is not), so use an
// intent:// URL for that host. Chrome then opens the app directly when it is installed, and
// only uses S.browser_fallback_url (the store/universal link) when it is not. There is no JS timer.
// farcaster.xyz is the current domain; warpcast.com only 301s here.
const FARCASTER_URL = `https://farcaster.xyz/~/frames/launch?domain=${APP_DOMAIN}`

function androidIntent(target: string): string {
  return (
    `intent://dapp?url=${encodeURIComponent(target)}` +
    `#Intent;scheme=cbwallet;package=org.toshi;` +
    `S.browser_fallback_url=${encodeURIComponent(universalLink(target))};end`
  )
}

function openInCoinbaseWallet() {
  const target = canonicalTarget()
  window.location.href = /Android/i.test(navigator.userAgent) ? androidIntent(target) : universalLink(target)
}

/**
 * Small, out-of-the-way alternative to the old full-width banner. The app works in a
 * plain mobile browser now, so opening in Coinbase Wallet / Farcaster is an option, not a nudge.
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
          <a
            href={universalLink(`${PRIMARY_URL}/`)}
            onClick={(e) => {
              e.preventDefault()
              openInCoinbaseWallet()
            }}
            className="flex items-center gap-2 px-3 py-2 text-blue-200 transition-colors hover:bg-blue-600/20">
            <span className="h-2 w-2 rounded-full bg-blue-500" aria-hidden />
            Coinbase Wallet
          </a>
          <a
            href={FARCASTER_URL}
            className="flex items-center gap-2 border-t border-white/10 px-3 py-2 text-[#c4b0ef] transition-colors hover:bg-[#8A63D2]/20"
          >
            <span className="h-2 w-2 rounded-full bg-[#8A63D2]" aria-hidden />
            Farcaster
          </a>
        </div>
      )}
    </div>
  )
}
