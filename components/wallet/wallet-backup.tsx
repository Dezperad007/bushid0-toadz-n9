"use client"

import { useState } from "react"
import { KeyRound, ShieldCheck, TriangleAlert } from "lucide-react"
import { GoldButton, Panel, ScreenHeader } from "./wallet-ui"

const CHECKS = [
  "I'm somewhere private, and no one can see my screen.",
  "Anyone with this key controls everything in the wallet. I will never share it, not even with support or the toad.",
  "I'll store it offline (paper or a password manager), never in a screenshot or chat.",
]

/**
 * Backup & export. Email/Google (Privy embedded) wallets can export their key
 * through Privy's own secure screen; this app never sees or stores the key.
 * Other wallets keep their recovery phrase in their own app.
 */
export function WalletBackup({
  canExportKey,
  walletName,
  onExport,
  onBack,
}: {
  canExportKey: boolean
  walletName: string | null
  onExport: () => Promise<void>
  onBack: () => void
}) {
  const [ticks, setTicks] = useState<boolean[]>(CHECKS.map(() => false))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const ready = ticks.every(Boolean)

  if (!canExportKey) {
    return (
      <div>
        <ScreenHeader title="Backup" onBack={onBack} />
        <Panel className="p-4">
          <ShieldCheck className="h-6 w-6 text-[#e0b23a]" />
          <p className="mt-2 text-sm font-semibold text-white">Your wallet app holds your backup</p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-300">
            {walletName ? `${walletName} keeps` : "Your wallet app keeps"} your recovery phrase. Open that app and follow its backup steps. This app never
            asks for your recovery phrase or private key, and anyone who does is trying to steal from you.
          </p>
        </Panel>
      </div>
    )
  }

  const run = async () => {
    setErr(null)
    setBusy(true)
    try {
      await onExport()
    } catch {
      setErr("The export screen didn't open. Try again in a moment.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <ScreenHeader title="Backup & export" onBack={onBack} />
      <div className="space-y-3">
        <Panel className="p-4">
          <KeyRound className="h-6 w-6 text-[#e0b23a]" />
          <p className="mt-2 text-sm font-semibold text-white">Export your private key</p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-300">
            Your email/Google wallet is secured by Privy. Exporting shows your private key in Privy&apos;s own secure window, so you can
            import this wallet into another app. This app never sees, stores or sends your key.
          </p>
        </Panel>
        <div className="flex gap-2 rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-[12px] leading-relaxed text-red-100">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p>Never type your key into a website or share it in a chat. Nobody from Bushido Toadz, Tobyworld or Privy will ever ask for it.</p>
        </div>
        <Panel className="space-y-2.5 p-4">
          {CHECKS.map((c, i) => (
            <label key={c} className="flex items-start gap-2.5 text-[12px] leading-relaxed text-zinc-200">
              <input
                type="checkbox"
                checked={ticks[i]}
                onChange={(e) => setTicks((t) => t.map((v, j) => (j === i ? e.target.checked : v)))}
                className="mt-0.5 accent-[#e0b23a]"
              />
              {c}
            </label>
          ))}
        </Panel>
        {err && <p className="text-xs text-red-300">{err}</p>}
        <GoldButton onClick={run} disabled={!ready || busy}>
          <KeyRound className="h-4 w-4" /> {busy ? "Opening Privy…" : "Show my private key in Privy"}
        </GoldButton>
      </div>
    </div>
  )
}
