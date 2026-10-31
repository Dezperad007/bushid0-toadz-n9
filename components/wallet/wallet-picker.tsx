"use client"

import { useEffect, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { WalletOption } from "@/lib/wallet-providers"
import { coinbaseIsHost, hostControlsWallet, isMobileBrowser, preloadCoinbaseSdk } from "@/lib/wallet-providers"
import { AccountChoiceRequired } from "@/hooks/use-wallet"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  options: WalletOption[]
  /** The wallet currently connected, if any. */
  current?: { method: string; rdns?: string; address?: string | null; name?: string | null } | null
  /** `fresh` = revoke the wallet's grant first so it shows its own account chooser. */
  onSelect: (option: WalletOption, address?: string, fresh?: boolean) => Promise<void>
  onDisconnect?: () => Promise<void> | void
  title?: string
}

type AccountStep = { option: WalletOption; accounts: string[]; walletName: string }

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

// Divine palette: navy + gold. Purple is reserved for Farcaster.
const card = "rounded-lg border border-[#e0b23a]/25 bg-[#06224a]/70"
const rowBtn =
  "flex w-full items-center gap-3 rounded-lg border border-[#e0b23a]/25 bg-[#06224a]/60 px-3 py-2.5 text-left transition-colors hover:border-[#e0b23a]/70 hover:bg-[#0a2d5e] disabled:opacity-60"

function WalletGlyph({ option }: { option: WalletOption }) {
  if (option.icon) return <img src={option.icon} alt="" className="h-8 w-8 rounded-md" />
  const letter = option.method === "farcaster" ? "F" : option.method === "coinbase" ? "C" : option.name.charAt(0)
  const tone =
    option.method === "farcaster"
      ? "bg-[#8a63d2]/25 text-[#d9c8ff] border-[#8a63d2]/50"
      : "bg-[#001F3F] text-[#ffe9a8] border-[#e0b23a]/50"
  return (
    <span className={`flex h-8 w-8 items-center justify-center rounded-md border text-sm font-bold ${tone}`} aria-hidden>
      {letter}
    </span>
  )
}

function describe(option: WalletOption): string {
  if (option.method === "farcaster") return "Provided by your Farcaster client"
  if (option.method === "coinbase") {
    if (option.name === "Base App wallet") return "Provided by Base App"
    return isMobileBrowser()
      ? "Passkey Smart Wallet or the Coinbase Wallet app"
      : "Passkey Smart Wallet or Coinbase Wallet mobile (QR) — no extension needed"
  }
  return "Browser extension"
}

export function WalletPicker({ open, onOpenChange, options, current, onSelect, onDisconnect, title = "Choose a wallet" }: Props) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [accountStep, setAccountStep] = useState<AccountStep | null>(null)

  useEffect(() => {
    if (open) preloadCoinbaseSdk()
  }, [open])

  const keyOf = (o: WalletOption) => `${o.method}:${o.rdns ?? ""}`
  const isCurrent = (o: WalletOption) => !!current && current.method === o.method && (current.rdns ?? "") === (o.rdns ?? "")
  const currentOption = current ? options.find(isCurrent) ?? null : null
  const others = options.filter((o) => !isCurrent(o))
  const hostOwned = !!current && hostControlsWallet(current.method as WalletOption["method"])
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

  const run = async (key: string, o: WalletOption, address?: string, fresh?: boolean) => {
    setError(null)
    setBusy(key)
    try {
      await onSelect(o, address, fresh)
      handleOpenChange(false)
    } catch (err) {
      if (err instanceof AccountChoiceRequired) setAccountStep({ option: o, accounts: err.accounts, walletName: err.walletName })
      else if ((err as any)?.code === 4001 || /reject|denied|cancel/i.test((err as any)?.message ?? ""))
        setError("Request cancelled in the wallet.")
      else if (/popup|blocked|window/i.test((err as any)?.message ?? ""))
        setError("Your browser blocked the wallet popup. Allow popups for this site, then tap the wallet again.")
      else setError(err instanceof Error ? err.message : "Could not connect. Please try again.")
    } finally {
      setBusy(null)
    }
  }

  const disconnect = async () => {
    setBusy("disconnect")
    try {
      await onDisconnect?.()
      handleOpenChange(false)
    } finally {
      setBusy(null)
    }
  }

  const hostNote =
    current?.method === "farcaster"
      ? "Your Farcaster client provides this wallet. To use a different one, change it in your Farcaster client's wallet settings and reopen the app."
      : hostOwned && coinbaseIsHost()
        ? "Base App provides this wallet. Switch accounts in Base App and the app follows automatically."
        : null

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm border-[#e0b23a]/40 bg-[#001F3F] text-white">
        <DialogHeader>
          <DialogTitle className="font-serif tracking-wide text-[#ffe9a8]">
            {accountStep ? "Choose an account" : title}
          </DialogTitle>
          <DialogDescription className="text-[#c9d6ea]">
            {accountStep
              ? `${accountStep.walletName} shared these accounts with the app.`
              : current
                ? "Switch account, use another wallet, or disconnect."
                : "Pick a wallet. You can switch or disconnect at any time."}
          </DialogDescription>
        </DialogHeader>

        {accountStep ? (
          <ul className="flex min-w-0 flex-col gap-2" aria-label="Available accounts">
            {accountStep.accounts.map((a) => (
              <li key={a}>
                <button type="button" onClick={() => run(a, accountStep.option, a)} disabled={busy !== null} className={`${rowBtn} font-mono text-sm`}>
                  <span className="flex-1">{short(a)}</span>
                  <span className="font-sans text-xs text-[#e0b23a]">
                    {busy === a ? "Switching…" : isCurrentAddress(a) ? "Current" : ""}
                  </span>
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={() => setAccountStep(null)}
                disabled={busy !== null}
                className="text-xs text-[#c9d6ea] underline-offset-4 hover:text-[#ffe9a8] hover:underline"
              >
                Back to wallets
              </button>
            </li>
          </ul>
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            {current && (
              <section className={`${card} p-3`} aria-label="Connected wallet">
                <div className="flex items-center gap-3">
                  {currentOption ? <WalletGlyph option={currentOption} /> : null}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#ffe9a8]">{current.name ?? currentOption?.name ?? "Connected wallet"}</p>
                    {current.address && <p className="font-mono text-xs text-[#c9d6ea]">{short(current.address)}</p>}
                  </div>
                  <span className="rounded-full border border-[#e0b23a]/40 px-2 py-0.5 text-[10px] uppercase tracking-wider text-[#e0b23a]">
                    Connected
                  </span>
                </div>
                {hostNote && (
                  <p
                    className={`mt-2 text-xs ${current.method === "farcaster" ? "text-[#d9c8ff]" : "text-[#c9d6ea]"}`}
                  >
                    {hostNote}
                  </p>
                )}
                <div className="mt-3 flex gap-2">
                  {currentOption && !hostOwned && (
                    <button
                      type="button"
                      onClick={() => run("fresh", currentOption, undefined, true)}
                      disabled={busy !== null}
                      className="flex-1 rounded-md border border-[#e0b23a]/60 bg-[#e0b23a]/10 px-2 py-1.5 text-xs font-medium text-[#ffe9a8] hover:bg-[#e0b23a]/20 disabled:opacity-60"
                    >
                      {busy === "fresh" ? "Opening wallet…" : "Pick a different account"}
                    </button>
                  )}
                  {onDisconnect && (
                    <button
                      type="button"
                      onClick={disconnect}
                      disabled={busy !== null}
                      className="flex-1 rounded-md border border-[#c9d6ea]/30 px-2 py-1.5 text-xs font-medium text-[#c9d6ea] hover:border-[#ffe9a8]/60 hover:text-[#ffe9a8] disabled:opacity-60"
                    >
                      {busy === "disconnect" ? "Disconnecting…" : "Disconnect"}
                    </button>
                  )}
                </div>
              </section>
            )}

            <section aria-label={current ? "Use another wallet" : "Available wallets"}>
              {current && <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#e0b23a]">Use another wallet</h3>}
              {others.length ? (
                <ul className="flex flex-col gap-2">
                  {others.map((o) => {
                    const key = keyOf(o)
                    return (
                      <li key={key}>
                        <button type="button" onClick={() => run(key, o, undefined, !!current)} disabled={busy !== null} className={rowBtn}>
                          <WalletGlyph option={o} />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="text-sm font-medium text-white">{o.name}</span>
                            <span className="truncate text-xs text-[#c9d6ea]">{describe(o)}</span>
                          </span>
                          <span className="text-xs text-[#e0b23a]">{busy === key ? "Connecting…" : ""}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="text-xs text-[#c9d6ea]">
                  No other wallets found in this browser. Install a wallet extension (MetaMask, Rabby, Coinbase Wallet) and reopen this menu, or disconnect and reconnect to pick a different account.
                </p>
              )}
            </section>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-md border border-[#e0b23a]/30 bg-[#e0b23a]/10 px-2 py-1.5 text-xs text-[#ffe9a8]">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
