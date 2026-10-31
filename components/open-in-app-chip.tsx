"use client"

import { useState } from "react"
import { ChevronDown, ExternalLink } from "lucide-react"

const APP_DOMAIN = "bushidotoadz.world"

// Coinbase Wallet (briefly branded "Base App"; Android package org.toshi).
// iOS: go.cb-w.com universal link opens the in-app browser at cb_url (store if not installed).
// Android: that link often isn't claimed as an App Link, so Chrome lands on Play Store and the
// cb_url is lost. Use an intent:// URL targeting org.toshi with the cbwallet://miniapp?url=
// scheme (what Reown AppKit uses for EVM), falling back to the universal link.
function coinbaseWalletLink(target: string): string {
  const enc = encodeURIComponent(target)
  const universal = `https://go.cb-w.com/dapp?cb_url=${enc}`
  if (typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent)) {
    return `intent://miniapp?url=${enc}#Intent;scheme=cbwallet;package=org.toshi;S.browser_fallback_url=${encodeURIComponent(universal)};end`
  }
  return universal
}
// farcaster.xyz is the current domain; warpcast.com only 301s here.
const FARCASTER_URL = `https://farcaster.xyz/~/frames/launch?domain=${APP_DOMAIN}`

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
            href={coinbaseWalletLink(`https://${APP_DOMAIN}/`)}
            onClick={(e) => {
              // Use the exact current page (path + query), fully encoded, at tap time.
              e.preventDefault()
              window.location.href = coinbaseWalletLink(window.location.href.split("#")[0])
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
