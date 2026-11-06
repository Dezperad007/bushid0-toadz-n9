"use client"

import { useOptionalPrivyBridge } from "./use-privy-bridge"

/** Replaces the legacy picker only on a configured, initialized Privy host. */
export function PrivyEntry({ children = null }: { children?: React.ReactNode }) {
  const privy = useOptionalPrivyBridge()
  if (!privy.enabled || privy.address) return children
  if (!privy.ready) return <span className="text-xs text-[#c9d6ea]">Preparing wallet…</span>
  return (
    <button type="button" onClick={privy.login} className="divine-cta flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-3 py-3 text-sm font-semibold">
      Connect to enter the swamp
    </button>
  )
}
