"use client"

import type { ReactNode } from "react"
import { ChevronLeft } from "lucide-react"

/** Shared bits for the wallet screens: header with back, section card, buttons. */
export function ScreenHeader({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-1 pb-3">
      {onBack && (
        <button
          onClick={onBack}
          aria-label="Back"
          className="-ml-1 inline-flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-[#001F3F] hover:text-[#e0b23a]"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      )}
      <h4 className="flex-1 font-serif text-sm uppercase tracking-[0.18em] text-[#e0b23a]">{title}</h4>
      {right}
    </div>
  )
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-[#e0b23a]/15 bg-[#001F3F]/70 ${className}`}>{children}</div>
}

export function GoldButton({ children, onClick, disabled, className = "", type = "button" }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string; type?: "button" | "submit" }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#e0b23a] px-4 py-3 text-sm font-semibold text-[#001F3F] transition-colors hover:bg-[#f0c75a] disabled:cursor-not-allowed disabled:bg-[#e0b23a]/35 disabled:text-[#001F3F]/70 ${className}`}
    >
      {children}
    </button>
  )
}

export function GhostButton({ children, onClick, className = "" }: { children: ReactNode; onClick?: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#e0b23a]/35 px-4 py-3 text-sm font-medium text-[#e0b23a] transition-colors hover:border-[#e0b23a] hover:bg-[#e0b23a]/10 ${className}`}
    >
      {children}
    </button>
  )
}

export function BaseChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#3B82F6]/40 bg-[#3B82F6]/10 px-2 py-0.5 text-[10px] font-medium text-[#93b8f8]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#3B82F6]" aria-hidden />
      Base
    </span>
  )
}

export function fmtUsd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—"
  if (n > 0 && n < 0.01) return "<$0.01"
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function fmtTokenAmount(s: string | number): string {
  const n = Number(s)
  if (!Number.isFinite(n)) return String(s)
  if (n === 0) return "0"
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 })
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 })
  return String(Number(n.toPrecision(3)))
}
