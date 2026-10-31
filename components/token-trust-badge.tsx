"use client"

import { BadgeCheck, ShieldAlert, TriangleAlert } from "lucide-react"
import type { TokenTrust } from "@/lib/token-trust"

/**
 * Consistent verified / unverified + warning indicator.
 * Gold check = verified registry. Neutral "Unverified" pill otherwise.
 * Amber triangle = caution, red shield = danger; hover/tap shows reasons.
 */
export function TokenTrustBadge({
  trust,
  compact = false,
  className = "",
}: {
  trust: TokenTrust | null | undefined
  compact?: boolean
  className?: string
}) {
  if (!trust) return null
  const why = trust.reasons.join("\n")
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 ${className}`}>
      {trust.verified ? (
        <span title="Verified — in the curated Bushido/Base registry" aria-label="Verified token" className="inline-flex">
          <BadgeCheck className="h-3 w-3 text-[#e0b23a]" />
        </span>
      ) : (
        <span
          title="Unverified — not in the curated registry"
          className="rounded border border-zinc-600/40 bg-zinc-800/40 px-1 text-[8px] uppercase leading-[14px] tracking-wide text-zinc-400"
        >
          Unverified
        </span>
      )}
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
        <span className="font-semibold">I understand this swap includes an unverified or flagged token</span> and I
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
