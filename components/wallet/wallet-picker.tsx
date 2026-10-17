"use client"

import { useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { WalletOption } from "@/lib/wallet-providers"
import { isMobileBrowser } from "@/lib/wallet-providers"
import { AccountChoiceRequired } from "@/hooks/use-wallet"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  options: WalletOption[]
  /** The wallet currently connected, if any — shown as "Connected" and de-emphasised. */
  current?: { method: string; rdns?: string; address?: string | null } | null
  onSelect: (option: WalletOption, address?: string) => Promise<void>
  title?: string
}

type AccountStep = { option: WalletOption; accounts: string[]; walletName: string }

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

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
    return option.name === "Base App wallet"
      ? "Your Base App wallet"
      : isMobileBrowser()
        ? "Passkey Smart Wallet or the Coinbase Wallet app — works in this browser"
        : "Smart Wallet or the Coinbase Wallet app — no extension needed"
  }
  return "Browser extension"
}

export function WalletPicker({ open, onOpenChange, options, current, onSelect, title = "Choose a wallet" }: Props) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [accountStep, setAccountStep] = useState<AccountStep | null>(null)

  const keyOf = (o: WalletOption) => `${o.method}:${o.rdns ?? ""}`
  const isCurrent = (o: WalletOption) => !!current && current.method === o.method && (current.rdns ?? "") === (o.rdns ?? "")
  const isCurrentAddress = (a: string) => !!current?.address && current.address.toLowerCase() === a.toLowerCase()

  const reset = () => {
    setError(null)
    setAccountStep(null)
    setBusy(null)
  }

  const handleOpenChange = (next: boolean) => {
    if (!next) reset()
    onOpenChange(next)
  }

  const chooseWallet = async (o: WalletOption) => {
    setError(null)
    setBusy(keyOf(o))
    try {
      await onSelect(o)
      handleOpenChange(false)
    } catch (err) {
      if (err instanceof AccountChoiceRequired) {
        setAccountStep({ option: o, accounts: err.accounts, walletName: err.walletName })
      } else {
        setError(err instanceof Error ? err.message : "Could not connect. Please try again.")
      }
    } finally {
      setBusy(null)
    }
  }

  const chooseAccount = async (address: string) => {
    if (!accountStep) return
    setError(null)
    setBusy(address)
    try {
      await onSelect(accountStep.option, address)
      handleOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not switch account. Please try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm border-gray-700 bg-gray-950 text-white">
        <DialogHeader>
          <DialogTitle className="font-serif tracking-wide">{accountStep ? "Choose an account" : title}</DialogTitle>
          <DialogDescription className="text-gray-400">
            {accountStep
              ? `${accountStep.walletName} shared these accounts with the app.`
              : isMobileBrowser() && options.every((o) => o.method === "coinbase")
                ? "Sign in with a passkey Smart Wallet or hand off to the Coinbase Wallet app — you stay right here."
                : "You can switch or disconnect at any time."}
          </DialogDescription>
        </DialogHeader>

        {accountStep ? (
          <ul className="flex flex-col gap-2" aria-label="Available accounts">
            {accountStep.accounts.map((a) => {
              const active = isCurrentAddress(a)
              return (
                <li key={a}>
                  <button
                    type="button"
                    onClick={() => chooseAccount(a)}
                    disabled={busy !== null}
                    className="flex w-full items-center gap-3 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-left font-mono text-sm transition-colors hover:border-gray-500 hover:bg-gray-800 disabled:opacity-60"
                  >
                    <span className="flex-1">{short(a)}</span>
                    <span className="font-sans text-xs text-gray-400">
                      {busy === a ? "Switching…" : active ? "Current" : ""}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Available wallets">
            {options.map((o) => {
              const key = keyOf(o)
              const active = isCurrent(o)
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => chooseWallet(o)}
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
        )}

        {accountStep && (
          <button
            type="button"
            onClick={() => setAccountStep(null)}
            disabled={busy !== null}
            className="self-start text-xs text-gray-400 underline-offset-4 hover:text-gray-200 hover:underline"
          >
            Back to wallets
          </button>
        )}

        {error && (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
