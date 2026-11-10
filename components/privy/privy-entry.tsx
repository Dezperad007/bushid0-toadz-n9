"use client"

import { useOptionalPrivyBridge } from "./use-privy-bridge"

/** Replaces the legacy picker only on a configured, initialized Privy host. */
export function PrivyEntry({ children = null }: { children?: React.ReactNode }) {
  const privy = useOptionalPrivyBridge()
  const retry = () => { if (privy.selectedAddress) void privy.selectWallet(privy.selectedAddress).catch(() => {}) }
  if (!privy.enabled || privy.address) return children
  if (!privy.ready) return <span className="text-xs text-[#c9d6ea]">Preparing wallet…</span>
  if (privy.isLoading && privy.selectedAddress && !privy.sessionError) {
    return (
      <div role="status" className="flex min-h-11 w-full items-center justify-center rounded-lg border border-[#e0b23a]/40 px-3 py-3 text-sm text-[#ffe9a8]">
        Confirm the sign-in in your wallet…
      </div>
    )
  }
  return (
    <button type="button" onClick={privy.sessionError && privy.selectedAddress ? retry : privy.login} className="divine-cta flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-3 py-3 text-sm font-semibold">
      {privy.sessionError ? "Retry wallet sign-in" : "Connect to enter the swamp"}
    </button>
  )
}
