"use client"

import { Bell, BellOff } from "lucide-react"
import { useWebPush } from "./use-web-push"

/**
 * Menu entry to turn the daily notification on or off later.
 * `variant="menu"` is a row for a dropdown; `variant="footer"` is a quiet text link.
 * Renders nothing inside Farcaster / Base App or where Web Push is unsupported.
 */
export function WebPushToggle({ variant = "menu" }: { variant?: "menu" | "footer" }) {
  const { status, busy, turnOn, turnOff } = useWebPush()
  if (!status || status.inMiniApp) return null

  // iPhone/iPad Safari: push only works after Add to Home Screen. Quiet hint in the menu only.
  if (status.iosNeedsInstall) {
    if (variant !== "menu") return null
    return (
      <p className="border-t border-white/10 px-3 py-2 text-[11px] leading-snug text-[#e0b23a]/70">
        Add to Home Screen to get daily notifications
      </p>
    )
  }
  if (!status.supported) return null

  const on = status.subscribed && status.permission === "granted"
  const blocked = status.permission === "denied"
  const label = blocked ? "Notifications blocked in browser settings" : on ? "Daily notifications: on" : "Daily notifications: off"
  const action = () => void (on ? turnOff() : turnOn())

  if (variant === "footer") {
    return (
      <button
        type="button"
        onClick={action}
        disabled={busy || blocked}
        aria-pressed={on}
        className="mx-auto flex min-h-11 items-center gap-1.5 px-3 text-[10px] tracking-wide text-[#e0b23a]/75 hover:text-[#e0b23a] disabled:opacity-60"
      >
        {on ? <Bell className="h-3 w-3" aria-hidden /> : <BellOff className="h-3 w-3" aria-hidden />}
        {busy ? "Updating…" : label}
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={action}
      disabled={busy || blocked}
      aria-pressed={on}
      className="flex min-h-11 items-center gap-2 border-t border-white/10 px-3 py-2 text-left text-[#e0b23a] transition-colors hover:bg-[#e0b23a]/10 disabled:opacity-60"
    >
      {on ? <Bell className="h-3.5 w-3.5" aria-hidden /> : <BellOff className="h-3.5 w-3.5" aria-hidden />}
      {busy ? "Updating…" : label}
    </button>
  )
}
