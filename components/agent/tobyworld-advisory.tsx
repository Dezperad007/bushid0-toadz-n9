"use client"

import { useState } from "react"
import { Info, X } from "lucide-react"
import { TOBYWORLD_ADVISORY, showTobyworldAdvisory } from "@/lib/tobyworld-advisory"

/**
 * Shared advisory body. Quotes, label, and Learn more all come from
 * TOBYWORLD_ADVISORY in lib/tobyworld-advisory.ts — never written out again here.
 */
export function TobyworldAdvisoryContent({
  className = "",
  onClose,
}: {
  className?: string
  onClose?: () => void
}) {
  const [open, setOpen] = useState(false)
  const a = TOBYWORLD_ADVISORY
  return (
    <div
      role="note"
      aria-label="Tobyworld advisory"
      className={`rounded-lg border border-[#e0b23a]/45 bg-[#001F3F] px-3 py-2.5 text-[12px] leading-relaxed text-zinc-200 ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#e0b23a]">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Advisory
        </p>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close advisory"
            className="-mr-1.5 -mt-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center text-[#e0b23a] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      <div className="mt-1.5 space-y-0.5">
        {a.excerpts.map((t) => (
          <p key={t} className="italic text-zinc-100">&ldquo;{t}&rdquo;</p>
        ))}
      </div>
      <p className="mt-1 text-[10px] text-[#e0b23a]/75">{a.label}</p>
      {open && (
        <div className="mt-2 space-y-2 border-t border-[#e0b23a]/20 pt-2">
          {a.posts.map((p) => (
            <p key={p.postId} className="whitespace-pre-line break-words text-[11px] text-zinc-300">
              {p.text}
              <span className="mt-0.5 block text-[10px] not-italic text-zinc-500">post {p.postId}</span>
            </p>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mt-1.5 text-[11px] font-medium text-[#e0b23a] underline-offset-2 hover:underline"
      >
        {open ? "Show less" : "Learn more"}
      </button>
    </div>
  )
}

/**
 * Informational notice near the Confirm button when buying TOBY, TABOSHI or PATIENCE.
 * Never blocks a swap. Driven by TOBYWORLD_ADVISORY in lib/tobyworld-advisory.ts.
 */
export function TobyworldAdvisory({ buyAddress, className = "" }: { buyAddress?: string | null; className?: string }) {
  if (!showTobyworldAdvisory(buyAddress)) return null
  return <TobyworldAdvisoryContent className={className} />
}
