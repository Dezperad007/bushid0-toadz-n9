"use client"

import { useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { WalletOption } from "@/lib/wallet-providers"
import { isMobileBrowser } from "@/lib/wallet-providers"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  options: WalletOption[]
  /** The wallet currently connected, if any — shown as "Connected" and de-emphasised. */
  current?: { method: string; rdns?: string } | null
  onSelect: (option: WalletOption) => Promise<void>
  title?: string
}

function WalletGlyph({ option }: { option: WalletOption }) {
  if (option.icon) {
    return <img src={option.icon} alt="" className="h-8 w-8 rounded-md" />
  }
  const letter = option.method === "farcaster" ? "F" : option.method === "coinbase" ? "C" : option.name.charAt(0)
  const tone =
    option.method === "farcaster"
      ? "bg-purple-600/30 text-purple-200 border-purple-500/40"
      : option.method === "coinbase"
        ? "bg-blue-600/30 text-blue-200 border-blue-500/40"
        : "bg-gray-700/50 text-gray-200 border-gray-500/40"
  return (
    <span className={`flex h-8 w-8 items-center justify-center rounded-md border text-sm font-bold ${tone}`} aria-hidden>
      {letter}
    </span>
  )
}

function describe(option: WalletOption): string {
  if (option.method === "farcaster") return "The wallet linked to your Farcaster account"
  if (option.method === "coinbase") {
    return option.name === "Base App wallet" ? "Your Base App wallet" : "Smart Wallet or the Coinbase Wallet app — no extension needed"
  }
  return "Browser extension"
}

export function WalletPicker({ open, onOpenChange, options, current, onSelect, title = "Choose a wallet" }: Props) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const keyOf = (o: WalletOption) => `${o.method}:${o.rdns ?? ""}`
  const isCurrent = (o: WalletOption) => !!current && current.method === o.method && (current.rdns ?? "") === (o.rdns ?? "")

  const handle = async (o: WalletOption) => {
    setError(null)
    setBusy(keyOf(o))
    try {
      await onSelect(o)
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not connect. Please try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm border-gray-700 bg-gray-950 text-white">
        <DialogHeader>
          <DialogTitle className="font-serif tracking-wide">{title}</DialogTitle>
          <DialogDescription className="text-gray-400">
            {isMobileBrowser() && options.every((o) => o.method === "coinbase")
              ? "On mobile, Coinbase Wallet opens this page inside its app."
              : "You can switch or disconnect at any time."}
          </DialogDescription>
        </DialogHeader>

        <ul className="flex flex-col gap-2" aria-label="Available wallets">
          {options.map((o) => {
            const key = keyOf(o)
            const active = isCurrent(o)
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => handle(o)}
                  disabled={busy !== null}
                  className="flex w-full items-center gap-3 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-left transition-colors hover:border-gray-500 hover:bg-gray-800 disabled:opacity-60"
                >
                  <WalletGlyph option={o} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium">{o.name}</span>
                    <span className="truncate text-xs text-gray-400">{describe(o)}</span>
                  </span>
                  <span className="text-xs text-gray-400">
                    {busy === key ? "Connecting…" : active ? "Connected · switch account" : ""}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>

        {error && (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
