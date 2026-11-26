"use client"

import { useEffect, useState } from "react"
import { useOptionalPrivyBridge } from "./use-privy-bridge"

/** How long the Privy login may take to initialize before we offer a reload. */
export const PRIVY_INIT_TIMEOUT_MS = 12_000

/** Replaces the legacy picker only on a configured, initialized Privy host. */
export function PrivyEntry({ children = null }: { children?: React.ReactNode }) {
  const privy = useOptionalPrivyBridge()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!privy.enabled || privy.ready) { setSlow(false); return }
    const timer = setTimeout(() => setSlow(true), PRIVY_INIT_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [privy.enabled, privy.ready])
  const retry = () => { if (privy.selectedAddress) void privy.selectWallet(privy.selectedAddress).catch(() => {}) }
  if (!privy.enabled || privy.address) return children
  if (!privy.ready) {
    // Never leave people on a spinner: a blocked or offline Privy load
    // (network, content blocker, unlisted domain) gets a clear way out.
    if (slow || privy.sdkError) {
      return (
        <div role="alert" className="flex w-full flex-col items-center gap-2 rounded-lg border border-[#e0b23a]/40 px-3 py-3 text-center text-xs text-[#c9d6ea]">
          Wallet sign-in couldn&apos;t load. Check your connection, then reload.
          <button type="button" onClick={() => window.location.reload()} className="divine-cta min-h-11 w-full rounded-lg px-3 py-2 text-sm font-semibold">
            Reload
          </button>
        </div>
      )
    }
    return <span className="text-xs text-[#c9d6ea]">Preparing wallet…</span>
  }
  if (privy.walletSetupStuck || (privy.walletSetupPending && !privy.selectedAddress)) {
    return (
      <div role="status" className="flex w-full flex-col items-center gap-2 rounded-lg border border-[#e0b23a]/40 px-3 py-3 text-center text-xs text-[#c9d6ea]">
        {privy.walletSetupStuck
          ? "Still setting up your wallet…"
          : "Setting up your wallet…"}
        {privy.walletSetupStuck && (
          <button type="button" onClick={() => privy.retryWalletSetup()} className="divine-cta min-h-11 w-full rounded-lg px-3 py-2 text-sm font-semibold">
            Retry
          </button>
        )}
      </div>
    )
  }
  if (privy.isLoading && privy.selectedAddress && !privy.sessionError) {
    return (
      <div role="status" className="flex w-full flex-col items-center gap-2 rounded-lg border border-[#e0b23a]/40 px-3 py-3 text-center text-sm text-[#ffe9a8]">
        Confirm the sign-in in your wallet…
        {privy.walletSetupStuck && (
          <button type="button" onClick={() => privy.retryWalletSetup()} className="divine-cta min-h-11 w-full rounded-lg px-3 py-2 text-xs font-semibold text-[#001F3F]">
            Retry
          </button>
        )}
      </div>
    )
  }
  return (
    <button type="button" onClick={privy.sessionError && privy.selectedAddress ? retry : privy.walletSetupStuck ? () => privy.retryWalletSetup() : privy.login} className="divine-cta flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-3 py-3 text-sm font-semibold">
      {privy.sessionError ? "Retry wallet sign-in" : "Connect to enter the swamp"}
    </button>
  )
}
