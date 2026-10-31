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
// iOS: the universal link works. Android: go.cb-w.com isn't reliably claimed as an App Link,
// and an intent:// pinned to package org.toshi fell through to its fallback on a real device.
// So on Android fire the app's own custom scheme directly (package-agnostic: whichever installed
// Coinbase/Base Wallet build registers cbwallet:// handles it); if the page is still visible
// after 1.6s the app didn't open, so fall back to the universal link (store if not installed).
// farcaster.xyz is the current domain; warpcast.com only 301s here.
const FARCASTER_URL = `https://farcaster.xyz/~/frames/launch?domain=${APP_DOMAIN}`

function openInCoinbaseWallet() {
  const target = canonicalTarget()
  const universal = universalLink(target)
  if (!/Android/i.test(navigator.userAgent)) {
    window.location.href = universal
    return
  }
  let left = false
  const onHide = () => { if (document.visibilityState === "hidden") left = true }
  document.addEventListener("visibilitychange", onHide)
  window.addEventListener("pagehide", onHide)
  window.location.href = `cbwallet://miniapp?url=${encodeURIComponent(target)}`
  window.setTimeout(() => {
    document.removeEventListener("visibilitychange", onHide)
    window.removeEventListener("pagehide", onHide)
    if (!left && document.visibilityState === "visible") window.location.href = universal
  }, 1600)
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
