"use client"

import { useState } from "react"
import { Check, Copy, Share2, TriangleAlert } from "lucide-react"
import { QrCode } from "./qr-code"
import { GhostButton, GoldButton, ScreenHeader, BaseChip } from "./wallet-ui"

export function WalletReceive({ address, onBack }: { address: string; onBack: () => void }) {
  const [copied, setCopied] = useState(false)
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function"
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {}
  }
  return (
    <div>
      <ScreenHeader title="Receive" onBack={onBack} right={<BaseChip />} />
      <div className="flex flex-col items-center rounded-2xl border border-[#e0b23a]/20 bg-[#001F3F]/70 p-5">
        <div className="rounded-2xl p-1.5 ring-1 ring-[#e0b23a]/40">
          <QrCode value={address} size={200} label="QR code of your Base address" />
        </div>
        <p className="mt-4 text-[11px] uppercase tracking-[0.16em] text-zinc-500">Your Base address</p>
        <p className="mt-1 break-all text-center font-mono text-[13px] leading-relaxed text-zinc-100" data-testid="receive-address">
          {address.slice(0, 2)}
          <span className="text-[#e0b23a]">{address.slice(2, 6)}</span>
          {address.slice(6, -4)}
          <span className="text-[#e0b23a]">{address.slice(-4)}</span>
        </p>
      </div>
      <div className="mt-3 space-y-2">
        <GoldButton onClick={copy}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied" : "Copy address"}
        </GoldButton>
        {canShare && (
          <GhostButton onClick={() => navigator.share({ text: address }).catch(() => {})}>
            <Share2 className="h-4 w-4" /> Share
          </GhostButton>
        )}
      </div>
      <div className="mt-3 flex gap-2 rounded-xl border border-[#e0b23a]/30 bg-[#e0b23a]/[0.07] p-3 text-[12px] leading-relaxed text-zinc-200">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#e0b23a]" />
        <p>
          Only send assets on the <span className="font-medium text-white">Base</span> network to this address. Coins sent from another
          network (like Ethereum mainnet or Solana) may not arrive here.
        </p>
      </div>
    </div>
  )
}
