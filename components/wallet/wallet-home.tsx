"use client"

import { useState } from "react"
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Check, ChevronRight, Copy, History, MessageCircle, RefreshCw, ShieldCheck, X } from "lucide-react"
import { BaseChip, Panel, fmtTokenAmount, fmtUsd } from "./wallet-ui"
import type { WalletScreen, WalletToken } from "./types"
import { shortAddr } from "@/lib/wallet-send"

const ELEMENT_EMOJI: Record<string, string> = {
  "0xb8d98a102b0079b69ffbc760c8d857a31653e56e": "🟦",
  "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f": "🍃",
  "0x6d96f18f00b815b2109a3766e79f6a7ad7785624": "🔺",
}

export function WalletHome({
  address,
  walletName,
  tokens,
  totalUSD,
  loading,
  error,
  onRefresh,
  go,
  onSwap,
  onAsk,
  showTip,
  onDismissTip,
}: {
  address: string
  walletName: string | null
  tokens: WalletToken[]
  totalUSD: number | null
  loading: boolean
  error: string | null
  onRefresh: () => void
  go: (s: WalletScreen) => void
  onSwap: () => void
  onAsk: () => void
  showTip: boolean
  onDismissTip: () => void
}) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {}
  }
  const visible = tokens.filter((t) => !t.suspicious)
  const hidden = tokens.length - visible.length
  const eth = tokens.find((t) => t.isNative)
  const empty = !loading && !error && visible.length === 0

  const actions = [
    { label: "Send", Icon: ArrowUpRight, onClick: () => go("send") },
    { label: "Receive", Icon: ArrowDownLeft, onClick: () => go("receive") },
    { label: "Swap", Icon: ArrowLeftRight, onClick: onSwap },
    { label: "Ask", Icon: MessageCircle, onClick: onAsk },
  ]

  return (
    <div className="space-y-3">
      <Panel className="relative overflow-hidden p-4">
        <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[#e0b23a]/10 blur-2xl" aria-hidden />
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-zinc-400">{walletName ?? "Your wallet"}</span>
            <BaseChip />
          </div>
          <button onClick={onRefresh} aria-label="Refresh balances" className="rounded-full p-1.5 text-zinc-500 hover:text-[#e0b23a]">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
        <p className="mt-2 text-[34px] font-semibold leading-none tracking-tight text-white" aria-live="polite">
          {loading && totalUSD == null ? <span className="inline-block h-8 w-32 animate-pulse rounded bg-zinc-700/60 align-middle" /> : fmtUsd(totalUSD)}
        </p>
        <p className="mt-1.5 text-xs text-zinc-400">{eth ? `${fmtTokenAmount(eth.balance)} ETH for fees and swaps` : "No ETH yet"}</p>
        <button
          onClick={copy}
          className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#e0b23a]/25 bg-[#001126] px-2.5 py-1 font-mono text-[11px] text-zinc-300 transition-colors hover:border-[#e0b23a]/60"
          aria-label="Copy your address"
        >
          {shortAddr(address)}
          {copied ? <Check className="h-3 w-3 text-[#e0b23a]" /> : <Copy className="h-3 w-3 text-zinc-500" />}
        </button>
      </Panel>

      <div className="grid grid-cols-4 gap-2">
        {actions.map(({ label, Icon, onClick }) => (
          <button
            key={label}
            onClick={onClick}
            className="group flex flex-col items-center gap-1.5 rounded-xl border border-[#e0b23a]/15 bg-[#001F3F]/60 py-3 text-[11px] font-medium text-zinc-200 transition-all hover:-translate-y-0.5 hover:border-[#e0b23a]/50 active:translate-y-0"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#e0b23a] text-[#001F3F] shadow-[0_0_14px_rgba(224,178,58,0.3)]">
              <Icon className="h-4 w-4" />
            </span>
            {label}
          </button>
        ))}
      </div>

      {showTip && (
        <div className="relative rounded-xl border border-[#e0b23a]/30 bg-[#e0b23a]/[0.07] p-3 pr-9 text-[12px] leading-relaxed text-zinc-200">
          <p className="font-medium text-[#e0b23a]">New here?</p>
          <p className="mt-0.5">Tap Receive to see your address and QR. Keep a little ETH on Base: every send or swap pays a tiny network fee in ETH.</p>
          <button onClick={onDismissTip} aria-label="Dismiss tip" className="absolute right-2 top-2 rounded p-1 text-zinc-500 hover:text-zinc-200">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <Panel>
        <p className="px-4 pb-1 pt-3 font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">Tokens</p>
        {error && <p className="px-4 pb-3 text-xs text-amber-300">{error}</p>}
        {empty && (
          <div className="px-4 pb-4 text-xs text-zinc-400">
            Nothing here yet. Tap <span className="text-[#e0b23a]">Receive</span> to fund this wallet with ETH on Base.
          </div>
        )}
        <ul className="divide-y divide-[#e0b23a]/10">
          {visible.slice(0, 8).map((t) => (
            <li key={t.address} className="flex items-center gap-3 px-4 py-2.5">
              {t.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.logo} alt="" className="h-7 w-7 rounded-full bg-zinc-800 object-cover" />
              ) : (
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#001126] text-[11px] font-semibold text-[#e0b23a]">
                  {ELEMENT_EMOJI[t.address.toLowerCase()] ?? t.symbol.slice(0, 2)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-white">
                  {t.symbol} {ELEMENT_EMOJI[t.address.toLowerCase()] && <span aria-hidden>{ELEMENT_EMOJI[t.address.toLowerCase()]}</span>}
                </p>
                <p className="truncate text-[11px] text-zinc-500">{fmtTokenAmount(t.balance)}</p>
              </div>
              <p className="text-sm font-medium text-zinc-100">{fmtUsd(t.balanceUSD)}</p>
            </li>
          ))}
        </ul>
        {hidden > 0 && <p className="px-4 py-2 text-[11px] text-zinc-500">{hidden} unverified token{hidden === 1 ? "" : "s"} hidden</p>}
      </Panel>

      <Panel>
        {[
          { label: "Activity", sub: "Recent sends, receives and swaps", Icon: History, s: "activity" as const },
          { label: "Backup & export", sub: "Keep your wallet safe", Icon: ShieldCheck, s: "backup" as const },
        ].map(({ label, sub, Icon, s }, i) => (
          <button
            key={s}
            onClick={() => go(s)}
            className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[#e0b23a]/5 ${i ? "border-t border-[#e0b23a]/10" : ""}`}
          >
            <Icon className="h-4 w-4 text-[#e0b23a]" />
            <span className="flex-1">
              <span className="block text-sm text-white">{label}</span>
              <span className="block text-[11px] text-zinc-500">{sub}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-zinc-600" />
          </button>
        ))}
      </Panel>
    </div>
  )
}
