"use client"

import { BadgeCheck, ShieldAlert, TriangleAlert } from "lucide-react"
import { SOURCE_LABELS, listingSummary, type Listing, type TokenTrust } from "@/lib/token-trust"

/**
 * Consistent verified / unverified + warning indicator.
 * Gold check = verified (Coinbase, or 2+ of Coinbase/CMC/CoinGecko/DexScreener).
 * Blue "Partial" = one source. Neutral "Unverified" = none. Pulse dot = still checking.
 * Amber triangle = caution, red shield = danger; hover/tap shows reasons.
 */
export function TokenTrustBadge({
  trust,
  compact = false,
  showSources = false,
  className = "",
}: {
  trust: TokenTrust | null | undefined
  compact?: boolean
  showSources?: boolean
  className?: string
}) {
  if (!trust) return null
  const why = trust.reasons.join("\n")
  const src = listingSummary(trust.listing)
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 ${className}`}>
      {trust.level === "verified" ? (
        <span title={`Verified — ${src}`} aria-label={`Verified token. ${src}`} className="inline-flex">
          <BadgeCheck className="h-3 w-3 text-[#e0b23a]" />
        </span>
      ) : trust.level === "partial" ? (
        <span
          title={`Partially listed — ${src}`}
          className="rounded border border-[#1652F0]/40 bg-[#1652F0]/10 px-1 text-[8px] uppercase leading-[14px] tracking-wide text-[#7fa3ff]"
        >
          {compact ? "1 src" : "Partial"}
        </span>
      ) : trust.level === "unverified" ? (
        <span
          title={`Unverified — ${src}`}
          className="rounded border border-zinc-600/40 bg-zinc-800/40 px-1 text-[8px] uppercase leading-[14px] tracking-wide text-zinc-400"
        >
          Unverified
        </span>
      ) : (
        <span title="Checking listings…" className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-500" />
      )}
      {showSources && trust.listing && <SourceChips listing={trust.listing} />}
      {trust.tier !== "none" && (
        <span
          title={why}
          aria-label={`${trust.tier === "danger" ? "Danger" : "Caution"}: ${why}`}
          tabIndex={0}
          className={`inline-flex items-center gap-0.5 rounded px-1 text-[8px] font-semibold uppercase leading-[14px] tracking-wide ${
            trust.tier === "danger"
              ? "border border-red-500/40 bg-red-500/10 text-red-400"
              : "border border-amber-500/40 bg-amber-500/10 text-amber-400"
          }`}
        >
          {trust.tier === "danger" ? <ShieldAlert className="h-2.5 w-2.5" /> : <TriangleAlert className="h-2.5 w-2.5" />}
          {!compact && (trust.tier === "danger" ? "Danger" : "Caution")}
        </span>
      )}
    </span>
  )
}

/** Explicit acknowledgement shown in confirm steps for unverified / flagged tokens. */
export function TrustAcknowledge({
  trusts,
  checked,
  onChange,
}: {
  trusts: TokenTrust[]
  checked: boolean
  onChange: (v: boolean) => void
}) {
  const danger = trusts.some((t) => t.tier === "danger")
  const reasons = Array.from(new Set(trusts.flatMap((t) => t.reasons)))
  return (
    <label
      className={`flex cursor-pointer gap-2 rounded-lg border px-2.5 py-2 text-[10px] leading-relaxed ${
        danger ? "border-red-500/40 bg-red-950/30 text-red-300" : "border-amber-500/40 bg-amber-950/25 text-amber-200"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#e0b23a]"
        aria-label="I understand the token risks"
      />
      <span>
        <span className="font-semibold">I understand this swap includes a token that is not fully verified or is flagged</span> and I
        have checked the contract myself.
        {reasons.length > 0 && (
          <ul className="mt-1 list-disc pl-3.5 opacity-90">
            {reasons.slice(0, 4).map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
      </span>
    </label>
  )
}

/** Per-source chips: "Coinbase ✓ CMC – CoinGecko ✓ DexScreener ✓". */
export function SourceChips({ listing }: { listing: Listing }) {
  return (
    <span className="inline-flex flex-wrap gap-0.5" title={listingSummary(listing)}>
      {(Object.keys(SOURCE_LABELS) as (keyof Listing)[]).map((k) => {
        const v = listing[k]
        return (
          <span
            key={k}
            title={`${SOURCE_LABELS[k]}: ${v === true ? "listed" : v === false ? "not listed" : "not checked"}`}
            className={`rounded px-1 text-[8px] leading-[14px] ${
              v === true
                ? "bg-[#e0b23a]/10 text-[#e0b23a]"
                : v === false
                  ? "bg-zinc-800/50 text-zinc-500"
                  : "bg-zinc-800/30 text-zinc-600"
            }`}
          >
            {SOURCE_LABELS[k]} {v === true ? "✓" : v === false ? "✗" : "–"}
          </span>
        )
      })}
    </span>
  )
}
