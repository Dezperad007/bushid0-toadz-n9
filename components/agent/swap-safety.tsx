"use client"

import { ShieldAlert, RefreshCw, ShieldCheck } from "lucide-react"
import { IMPACT_CONFIRM_PCT, TYPED_CONFIRM_WORD, typedConfirmOk } from "@/lib/swap-limits"

type Sec = { honeypot?: boolean; warnings?: string[]; sellTaxPct?: number | null; buyTaxPct?: number | null } | null | undefined

/** Red warning + "type SWAP" box shown when price impact is at/above IMPACT_CONFIRM_PCT. Never a hard block. */
export function HighImpactConfirm({
  impactPct,
  value,
  onChange,
  disabled,
}: {
  impactPct: number | null
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const lost = impactPct !== null ? Math.abs(impactPct).toFixed(1) : `${IMPACT_CONFIRM_PCT}+`
  return (
    <div className="rounded-lg border border-red-500/50 bg-red-950/40 px-3 py-2.5" data-testid="high-impact-confirm">
      <p className="flex gap-1.5 text-[11px] font-semibold leading-relaxed text-red-300">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          Very high price impact: you lose about {lost}% of this trade&apos;s value to the pool. Thin pools move a lot
          on small trades.
        </span>
      </p>
      <label className="mt-2 block text-[10px] text-red-200/80">
        Type <span className="font-mono font-bold text-red-200">{TYPED_CONFIRM_WORD}</span> to continue anyway
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder={TYPED_CONFIRM_WORD}
          aria-label={`Type ${TYPED_CONFIRM_WORD} to confirm a high price impact swap`}
          className={`mt-1 w-full rounded-md border bg-[#001126] px-2 py-1.5 font-mono text-sm uppercase tracking-widest text-white outline-none placeholder:text-zinc-600 ${
            typedConfirmOk(value) ? "border-[#e0b23a]" : "border-red-500/50 focus:border-red-400"
          }`}
        />
      </label>
    </div>
  )
}

/** Shown instead of signing when the fresh build is >~1% worse than the quote the user saw. */
export function RequoteNotice({
  symbol,
  shownAmount,
  newAmount,
  minAmount,
  worseBps,
  impactPct,
  onAccept,
  onCancel,
  busy,
}: {
  symbol: string
  shownAmount: string
  newAmount: string
  minAmount: string | null
  worseBps: number
  impactPct: number | null
  onAccept: () => void
  onCancel: () => void
  busy?: boolean
}) {
  return (
    <div className="rounded-lg border border-[#e0b23a]/50 bg-[#e0b23a]/10 px-3 py-2.5" data-testid="requote-notice">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#e0b23a]">
        <RefreshCw className="h-3.5 w-3.5" />
        The price moved
      </p>
      <p className="mt-1 text-[11px] leading-relaxed text-zinc-300">
        Nothing was signed. The router&apos;s fresh route gives about {(worseBps / 100).toFixed(2)}% less than the quote you
        saw. Review the new numbers:
      </p>
      <dl className="mt-2 space-y-1 text-[11px]">
        <div className="flex justify-between gap-2">
          <dt className="text-zinc-500">You saw</dt>
          <dd className="truncate font-mono text-zinc-500 line-through">
            {shownAmount} {symbol}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-zinc-400">You now get</dt>
          <dd className="truncate font-mono font-semibold text-[#e0b23a]">
            {newAmount} {symbol}
          </dd>
        </div>
        {minAmount && (
          <div className="flex justify-between gap-2">
            <dt className="text-zinc-400">Min. received (router)</dt>
            <dd className="truncate font-mono text-zinc-200">
              {minAmount} {symbol}
            </dd>
          </div>
        )}
        {impactPct !== null && (
          <div className="flex justify-between gap-2">
            <dt className="text-zinc-400">Price impact</dt>
            <dd className={`font-mono ${impactPct <= -IMPACT_CONFIRM_PCT ? "text-red-400" : impactPct <= -3 ? "text-amber-400" : "text-zinc-200"}`}>
              {impactPct.toFixed(2)}%
            </dd>
          </div>
        )}
      </dl>
      <div className="mt-2.5 flex gap-2">
        <button
          onClick={onCancel}
          disabled={busy}
          className="flex-1 rounded-lg border border-[#e0b23a]/30 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-[#e0b23a]/10"
        >
          Cancel
        </button>
        <button
          onClick={onAccept}
          disabled={busy}
          className="flex-1 rounded-lg bg-[#e0b23a] px-3 py-2 text-xs font-semibold text-[#001F3F] hover:bg-[#f0c75a]"
        >
          Accept new price
        </button>
      </div>
    </div>
  )
}

/** One-line contract scan summary (GoPlus). */
export function securitySummary(sec: Sec): { text: string; tone: "ok" | "warn" | "bad" } {
  if (sec === undefined) return { text: "—", tone: "ok" }
  if (sec === null) return { text: "unavailable", tone: "warn" }
  if (sec.honeypot) return { text: "honeypot risk", tone: "bad" }
  const tax = Math.max(sec.sellTaxPct ?? 0, sec.buyTaxPct ?? 0)
  if (tax >= 10) return { text: `tax ${tax.toFixed(1)}%`, tone: "bad" }
  if ((sec.warnings?.length ?? 0) > 0) return { text: `${sec.warnings!.length} flag${sec.warnings!.length === 1 ? "" : "s"}`, tone: "warn" }
  return { text: "no honeypot or tax found", tone: "ok" }
}

export function ScanIcon({ tone }: { tone: "ok" | "warn" | "bad" }) {
  return tone === "ok" ? (
    <ShieldCheck className="h-3 w-3 text-[#e0b23a]" />
  ) : (
    <ShieldAlert className={`h-3 w-3 ${tone === "bad" ? "text-red-400" : "text-amber-400"}`} />
  )
}
