"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { Bell, X } from "lucide-react"
import { shouldShowPushPrompt } from "@/lib/web-push-shared"
import { markPromptDismissed, promptDismissed, registerPushWorker } from "@/lib/web-push-client"
import { peekNotifShareIntent } from "@/lib/notif-share-intent"
import { isShareModalOpen, subscribeShareModal } from "@/lib/share-modal-presence"
import { isGamePlaying, subscribeGamePlaying } from "@/lib/game-play-presence"
import { useWebPush } from "./use-web-push"

/**
 * One-time "Turn on daily notifications" card for the browser / installed app.
 * Never shown inside Farcaster or Base App (they already notify), never on iOS
 * outside a Home Screen install, never again once dismissed or answered.
 */
export function WebPushPrompt({ placement = "floating" }: { placement?: "floating" | "inline" }) {
  const pathname = usePathname()
  const { status, busy, turnOn } = useWebPush()
  const [ready, setReady] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [gamePlaying, setGamePlaying] = useState(false)

  useEffect(() => {
    const sync = () => setShareOpen(isShareModalOpen())
    sync()
    return subscribeShareModal(sync)
  }, [])

  useEffect(() => {
    const sync = () => setGamePlaying(isGamePlaying())
    sync()
    return subscribeGamePlaying(sync)
  }, [])

  // Register the worker for browsers that already opted in (keeps push delivery alive).
  useEffect(() => {
    if (status?.supported && !status.inMiniApp && status.permission === "granted") void registerPushWorker()
  }, [status?.supported, status?.inMiniApp, status?.permission])

  // Let the page settle (and any wallet/sign-in UI appear) before offering.
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 6000)
    return () => clearTimeout(t)
  }, [])

  if (!status || !ready || hidden) return null
  // Arrived from a notification tap: they already get notifications, and the riddle
  // share modal is open. Don't cover it (not a dismissal; may show on a later visit).
  if (!note && (shareOpen || gamePlaying || peekNotifShareIntent())) return null
  if (!note && typeof window !== "undefined" && window.location.pathname.startsWith("/share/")) return null
  // The game page keeps its own preview and play controls clear; the prompt still appears on the rest of the site.
  if (!note && typeof window !== "undefined" && window.location.pathname.startsWith("/game")) return null
  // Cycle board content is the page; the opt-in still appears inline on Home.
  if (!note && placement === "floating" && pathname.startsWith("/leaderboard")) return null
  if (!note && !shouldShowPushPrompt({ ...status, dismissed: promptDismissed() })) return null
  // Home shows the same prompt inline under the Cycle banner so it never covers that card.
  if (placement === "floating" && pathname === "/") return null
  if (placement === "inline" && pathname !== "/") return null

  const close = () => {
    markPromptDismissed()
    setHidden(true)
  }

  return (
    <div
      role="dialog"
      aria-label="Daily notifications"
      className={`${placement === "inline" ? "relative mt-2 w-full" : "fixed inset-x-3 z-[9980] mx-auto max-w-sm"} rounded-xl border border-[#e0b23a]/40 bg-[#001F3F]/95 p-3 text-left shadow-[0_10px_40px_rgba(0,0,0,0.55)] backdrop-blur-md sm:p-4`}
      style={placement === "inline" ? undefined : { bottom: "calc(5.75rem + env(safe-area-inset-bottom))" }}
    >
      <button
        type="button"
        onClick={close}
        aria-label="Not now"
        className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full text-[#e0b23a]/70 hover:text-[#e0b23a]"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
      <div className="flex items-start gap-3 pr-8">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#e0b23a]/50 bg-[#e0b23a]/10">
          <Bell className="h-4 w-4 text-[#e0b23a]" aria-hidden />
        </span>
        <div>
          <p className="font-serif text-sm font-semibold tracking-wide text-[#e0b23a]">Turn on daily notifications</p>
          <p className="mt-1 text-xs leading-relaxed text-blue-100/85">
            {note ?? "One short toad lore drop each morning at 9 AM ET."}
          </p>
        </div>
      </div>
      {!note && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              markPromptDismissed()
              const r = await turnOn()
              if (r.ok) setHidden(true)
              else if (r.reason === "denied") setNote("Notifications are blocked for this site. You can allow them in your browser settings.")
              else if (r.reason === "default") setHidden(true)
              else setNote("Couldn't turn notifications on right now. Try again later from the bottom of the page.")
            }}
            className="min-h-11 flex-1 rounded-lg bg-gradient-to-b from-[#f3cf6a] to-[#c8961f] px-3 text-sm font-semibold text-[#001F3F] disabled:opacity-60"
          >
            {busy ? "Turning on…" : "Turn on"}
          </button>
          <button
            type="button"
            onClick={close}
            className="min-h-11 rounded-lg border border-[#e0b23a]/40 px-3 text-sm text-[#e0b23a] hover:bg-[#e0b23a]/10"
          >
            Not now
          </button>
        </div>
      )}
      {note && (
        <button type="button" onClick={close} className="mt-3 min-h-11 w-full rounded-lg border border-[#e0b23a]/40 text-sm text-[#e0b23a]">
          OK
        </button>
      )}
    </div>
  )
}
