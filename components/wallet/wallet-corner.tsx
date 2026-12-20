"use client"

import { useState } from "react"
import { Wallet, ChevronDown, Copy, Check, RefreshCw, LogOut } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useOptionalPrivyBridge } from "@/components/privy/use-privy-bridge"
import { openPrivyWalletPicker } from "@/components/privy/privy-wallet-picker-store"
import { AdvisoryInfoButton } from "@/components/agent/advisory-info-button"

interface WalletCornerProps {
  address: string | null
  walletName: string | null
  isConnected: boolean
  isLoading: boolean
  isOnBase: boolean
  onConnect: () => void
  onSwitch: () => void
  onDisconnect: () => void
}

function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

export function WalletCorner({
  address,
  walletName,
  isConnected,
  isLoading,
  isOnBase,
  onConnect,
  onSwitch,
  onDisconnect,
}: WalletCornerProps) {
  const privy = useOptionalPrivyBridge()
  const [copied, setCopied] = useState(false)

  const copyAddress = async () => {
    if (!address) return
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable, ignore */
    }
  }

  const pillClass =
    "relative inline-flex h-8 items-center gap-1.5 rounded-full before:pointer-events-none before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] rounded-full border border-white/15 bg-[#001F3F]/70 px-3 text-xs text-white/80 backdrop-blur-md transition-colors hover:border-white/30 hover:text-white disabled:opacity-60"

  if (!isConnected || !address) {
    const retrySignIn = Boolean(privy.enabled && (privy.sessionError && privy.selectedAddress || privy.walletSetupStuck))
    const privyBlocked = Boolean(privy.enabled && privy.sdkError && !privy.ready)
    return (
      <div className="fixed right-3 top-3 z-[100] flex items-center gap-1.5" style={{ top: "max(0.75rem, env(safe-area-inset-top))" }}>
        <AdvisoryInfoButton />
        <button type="button" onClick={privyBlocked ? () => window.location.reload() : privy.walletSetupStuck ? () => privy.retryWalletSetup() : onConnect} disabled={isLoading && !privyBlocked} className={pillClass} aria-label={privyBlocked ? "Reload wallet sign-in" : retrySignIn ? "Retry wallet sign-in" : "Connect wallet"}>
          <Wallet className="size-3.5" aria-hidden="true" />
          <span>{privyBlocked ? "Retry" : isLoading && !privy.walletSetupStuck ? "Connecting…" : retrySignIn ? (privy.walletSetupStuck ? "Retry" : "Retry sign-in") : "Connect"}</span>
        </button>
      </div>
    )
  }

  // Radix's modal menu sets `pointer-events: none` on <body> while open. Opening the
  // picker dialog from a menu item before the menu has closed leaves that stuck, so the
  // dialog can't be clicked. Non-modal menu + deferring the action past the close avoids it.
  const afterClose = (fn: () => void) => () => setTimeout(fn, 50)

  return (
    <div className="fixed right-3 top-3 z-[100] flex items-center gap-1.5" style={{ top: "max(0.75rem, env(safe-area-inset-top))" }}>
      <AdvisoryInfoButton />
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button type="button" className={pillClass} aria-label="Wallet menu">
            <span
              className={`size-1.5 rounded-full ${isOnBase ? "bg-[#3B82F6]" : "bg-yellow-400"}`}
              aria-hidden="true"
            />
            <span className="font-mono">{shortAddress(address)}</span>
            <ChevronDown className="size-3 opacity-60" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={6}
          className="z-[10000] w-56 border-white/15 bg-[#0a1f3a] text-white/90"
        >
          <DropdownMenuLabel className="flex flex-col gap-0.5 font-normal">
            <span className="text-xs text-white/60">{walletName ?? "Wallet"}</span>
            <span className={`text-xs ${isOnBase ? "text-green-400" : "text-yellow-400"}`}>
              {isOnBase ? "Base" : "Wrong network"}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="bg-white/10" />
          <DropdownMenuItem onClick={copyAddress} className="gap-2 text-xs focus:bg-white/10 focus:text-white">
            {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            {copied ? "Copied" : "Copy address"}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={afterClose(privy.enabled ? openPrivyWalletPicker : onSwitch)}
            onClick={afterClose(privy.enabled ? openPrivyWalletPicker : onSwitch)}
            className="min-h-11 cursor-pointer gap-2 text-xs focus:bg-white/10 focus:text-white"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Switch wallet
          </DropdownMenuItem>
          <DropdownMenuSeparator className="bg-white/10" />
          <DropdownMenuItem
            onSelect={afterClose(onDisconnect)}
            onClick={afterClose(onDisconnect)}
            className="min-h-11 cursor-pointer gap-2 text-xs text-red-300 focus:bg-red-950/40 focus:text-red-200"
          >
            <LogOut className="size-3.5" aria-hidden="true" />
            Disconnect
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
