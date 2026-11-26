"use client"

import { useEffect, useState } from "react"
import { ExternalLink, LogOut, Mail, Plus, Wallet } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PRIVY_PICKER_EVENT } from "./privy-wallet-picker-store"
import { useOptionalPrivyBridge } from "./use-privy-bridge"

const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`
const row = "flex w-full items-center gap-3 rounded-lg border border-[#e0b23a]/25 bg-[#06224a]/70 px-3 py-3 text-left transition-colors hover:border-[#e0b23a]/70 hover:bg-[#0a2d5e] disabled:opacity-60"

export function PrivyWalletPicker() {
  const privy = useOptionalPrivyBridge()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [localError, setLocalError] = useState("")
  const [copied, setCopied] = useState(false)
  const [opening, setOpening] = useState(false)

  const [queued, setQueued] = useState(false)
  useEffect(() => {
    const onOpen = () => {
      setLocalError("")
      if (!privy.enabled) return
      if (!privy.ready) { setQueued(true); return }
      setOpen(true)
    }
    window.addEventListener(PRIVY_PICKER_EVENT, onOpen)
    return () => window.removeEventListener(PRIVY_PICKER_EVENT, onOpen)
  }, [privy.enabled, privy.ready])
  useEffect(() => {
    if (privy.enabled && privy.ready && queued) { setOpen(true); setQueued(false) }
  }, [privy.enabled, privy.ready, queued])
  if (!privy.enabled) return null

  const active = privy.wallets.find((wallet) => wallet.address.toLowerCase() === (privy.address ?? privy.selectedAddress)?.toLowerCase())
  const hasActive = Boolean(active)
  const text = localError || privy.error || (privy.sdkError ? "Wallet setup could not be reached. Check your connection and try again." : "")

  const select = async (address: string): Promise<boolean> => {
    setPending(address)
    setLocalError("")
    privy.clearSessionError()
    try {
      await privy.selectWallet(address)
      setOpen(false)
      return true
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Please try again.")
      return false
    } finally {
      setPending(null)
    }
  }
  const connect = async () => {
    setOpening(true)
    setLocalError("")
    try {
      // Connecting another wallet is an explicit user action. It never creates
      // a signature until that new wallet is actually selected below.
      setOpen(false)
      await privy.connect()
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Please try again.")
    } finally {
      setOpening(false)
    }
  }
  const disconnect = async () => {
    setPending("disconnect")
    await privy.disconnect()
    setPending(null)
    setOpen(false)
  }
  const copy = async (address: string) => {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setLocalError("Clipboard unavailable. You can copy the address in your wallet.")
    }
  }

  return (
    <Dialog open={open && privy.ready} onOpenChange={setOpen} modal={false}>
      <DialogContent className="z-[10000] max-w-sm border-[#e0b23a]/40 bg-[#001F3F] text-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-serif tracking-wide text-[#ffe9a8]">
            <Wallet className="size-5 text-[#e0b23a]" aria-hidden /> Your wallets
          </DialogTitle>
          <DialogDescription className="text-[#c9d6ea]">
            Choose your active Base wallet or connect another one.
          </DialogDescription>
        </DialogHeader>
        <ul aria-label="Connected wallets" className="flex flex-col gap-2">
          {privy.wallets.map((wallet) => {
            const selected = wallet.address.toLowerCase() === privy.address?.toLowerCase()
            return (
              <li key={`${wallet.isEmbedded}:${wallet.address}`}>
                <button type="button" disabled={pending !== null} onClick={() => select(wallet.address)} className={row} aria-pressed={selected}>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-[#e0b23a]/50 bg-[#001F3F] text-[#ffe9a8]">
                    <Wallet className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-white">{wallet.name}</span>
                    <span className="block truncate font-mono text-xs text-[#c9d6ea]">{short(wallet.address)}</span>
                  </span>
                  <span className="shrink-0 text-xs text-[#e0b23a]">
                    {pending === wallet.address ? "Switching…" : selected ? "Active" : "Use"}
                  </span>
                </button>
                {selected && (
                  <div className="flex gap-4 px-3 py-1.5 text-xs">
                    <button type="button" onClick={() => copy(wallet.address)} className="text-[#c9d6ea] hover:text-[#ffe9a8]">{copied ? "Copied" : "Copy address"}</button>
                    <a href={`https://basescan.org/address/${wallet.address}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[#3B82F6] hover:text-[#ffe9a8]">View on Base <ExternalLink className="size-3" aria-hidden /></a>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {text && <p role="alert" className="rounded-md border border-[#e0b23a]/30 bg-[#e0b23a]/10 px-3 py-2 text-xs text-[#ffe9a8]">{text}</p>}
        {privy.sessionError && active && (
          <div className="rounded-lg border border-[#e0b23a]/30 bg-[#06224a]/70 p-3 text-xs text-[#c9d6ea]">
            Wallet sign-in was not completed. Points cannot be saved until it succeeds.
            <button type="button" onClick={() => void select(active.address)} className="mt-2 block font-semibold text-[#ffe9a8] underline underline-offset-4">Try wallet sign-in again</button>
          </div>
        )}
        <button type="button" onClick={connect} disabled={opening || pending !== null} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#e0b23a] px-3 py-3 text-sm font-semibold text-[#001F3F] hover:bg-[#ffe9a8] disabled:opacity-60">
          <Plus className="size-4" aria-hidden /> Connect another wallet
        </button>
        <button type="button" onClick={() => { setOpen(false); privy.loginWithEmailOrSocial() }} disabled={opening || pending !== null} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#e0b23a]/50 px-3 py-2 text-sm font-semibold text-[#ffe9a8] hover:bg-[#e0b23a]/10 disabled:opacity-60">
          <Mail className="size-4" aria-hidden /> Use email or Google instead
        </button>
        {hasActive && (
          <button type="button" onClick={disconnect} disabled={pending !== null} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#e0b23a]/30 px-3 py-2 text-sm text-[#c9d6ea] hover:bg-[#e0b23a]/10 hover:text-[#ffe9a8]">
            <LogOut className="size-4" aria-hidden /> {pending === "disconnect" ? "Disconnecting…" : "Disconnect and sign out"}
          </button>
        )}
      </DialogContent>
    </Dialog>
  )
}
