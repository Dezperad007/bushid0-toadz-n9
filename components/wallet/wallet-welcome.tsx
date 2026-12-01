"use client"

import { useState } from "react"
import Image from "next/image"
import { KeyRound, Mail, ShieldCheck, Sparkles, Wallet } from "lucide-react"
import { GhostButton, GoldButton, BaseChip } from "./wallet-ui"

const STEPS = [
  {
    Icon: Wallet,
    title: "A simple wallet on Base",
    body: "Hold ETH, TOBY, TABOSHI, PATIENCE and any Base token. Send, receive and swap in a few taps.",
  },
  {
    Icon: ShieldCheck,
    title: "Only you can move your funds",
    body: "Every send and swap opens your wallet to confirm. Nothing moves until you approve it.",
  },
  {
    Icon: Sparkles,
    title: "Ask the toad anything",
    body: "Prices, your portfolio, what a swap card means, and the lore. Plain words, no jargon.",
  },
] as const

/**
 * First screen for visitors with no wallet connected. Three short steps, then
 * two ways in: an email/Google wallet (created by Privy) or an existing wallet.
 */
export function WalletWelcome({
  avatarSrc,
  canCreate,
  onCreate,
  onConnect,
}: {
  avatarSrc: string
  /** Privy is available, so email/Google wallets can be created here. */
  canCreate: boolean
  onCreate: () => void
  onConnect: () => void
}) {
  const [step, setStep] = useState(0)
  const s = STEPS[step]
  const last = step === STEPS.length - 1
  return (
    <div className="flex h-full flex-col overflow-y-auto overscroll-contain px-5 pb-5 pt-6">
      <div className="flex flex-col items-center text-center">
        <div className="relative h-16 w-16 overflow-hidden rounded-full ring-2 ring-[#e0b23a]/50 shadow-[0_0_30px_rgba(224,178,58,0.3)]">
          <Image src={avatarSrc} alt="" fill sizes="64px" className="object-cover" />
        </div>
        <p className="mt-3 font-serif text-xs uppercase tracking-[0.22em] text-[#e0b23a]">Welcome, pond dweller</p>
        <div className="mt-2"><BaseChip /></div>
      </div>

      <div key={step} className="mt-6 transition-opacity rounded-2xl border border-[#e0b23a]/15 bg-[#001F3F]/70 p-5">
        <s.Icon className="h-6 w-6 text-[#e0b23a]" aria-hidden />
        <h4 className="mt-3 text-base font-semibold text-white">{s.title}</h4>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">{s.body}</p>
      </div>

      <div className="mt-4 flex justify-center gap-1.5" role="tablist" aria-label="Welcome steps">
        {STEPS.map((_, i) => (
          <button
            key={i}
            role="tab"
            aria-selected={i === step}
            aria-label={`Step ${i + 1}`}
            onClick={() => setStep(i)}
            className={`h-1.5 rounded-full transition-all ${i === step ? "w-6 bg-[#e0b23a]" : "w-1.5 bg-zinc-600"}`}
          />
        ))}
      </div>

      <div className="mt-auto space-y-2 pt-6">
        {!last ? (
          <>
            <GoldButton onClick={() => setStep(step + 1)}>Next</GoldButton>
            <button onClick={() => setStep(STEPS.length - 1)} className="w-full py-2 text-xs text-zinc-500 hover:text-zinc-300">
              Skip
            </button>
          </>
        ) : canCreate ? (
          <>
            <GoldButton onClick={onCreate}>
              <Mail className="h-4 w-4" /> Create a wallet with email or Google
            </GoldButton>
            <GhostButton onClick={onConnect}>
              <KeyRound className="h-4 w-4" /> I already have a wallet
            </GhostButton>
            <p className="pt-1 text-center text-[11px] leading-relaxed text-zinc-500">
              Email and Google wallets are created by Privy. You can export your key any time from Backup.
            </p>
          </>
        ) : (
          <>
            <GoldButton onClick={onConnect}>
              <Wallet className="h-4 w-4" /> Connect your wallet
            </GoldButton>
            <p className="pt-1 text-center text-[11px] text-zinc-500">Or tap Reveal on the home page and this toad will find your pond.</p>
          </>
        )}
      </div>
    </div>
  )
}
