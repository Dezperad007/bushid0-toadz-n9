"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Info } from "lucide-react"
import { TOBYWORLD_ADVISORY } from "@/lib/tobyworld-advisory"
import { TobyworldAdvisoryContent } from "@/components/agent/tobyworld-advisory"

/**
 * Compact gold "i" button that opens the same Tobyworld advisory used on the
 * swap surfaces. Content is TobyworldAdvisoryContent / TOBYWORLD_ADVISORY —
 * no quotes are typed here. Opens on tap (no hover-only behavior) for
 * Farcaster and Coinbase Wallet webviews.
 */
export function AdvisoryInfoButton({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0, maxHeight: 0 })

  const place = () => {
    const btn = btnRef.current
    if (!btn) return
    const r = btn.getBoundingClientRect()
    const margin = 12
    const width = Math.min(328, Math.max(0, window.innerWidth - margin * 2))
    let left = r.right - width
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin))
    let top = r.bottom + 8
    let maxHeight = window.innerHeight - top - margin
    if (maxHeight < 160 && r.top > window.innerHeight - r.bottom) {
      maxHeight = r.top - margin * 2
      top = Math.max(margin, r.top - 8 - Math.min(maxHeight, 420))
      maxHeight = r.top - 8 - top
    }
    setPos({ top, left, width, maxHeight: Math.max(120, maxHeight) })
  }

  useLayoutEffect(() => {
    setMounted(true)
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopImmediatePropagation()
      setOpen(false)
    }
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node
      if (btnRef.current?.contains(t) || panelRef.current?.contains(t)) return
      setOpen(false)
    }
    const onReposition = () => place()
    document.addEventListener("keydown", onKey, true)
    document.addEventListener("pointerdown", onPointer)
    window.addEventListener("resize", onReposition)
    window.addEventListener("scroll", onReposition, true)
    return () => {
      document.removeEventListener("keydown", onKey, true)
      document.removeEventListener("pointerdown", onPointer)
      window.removeEventListener("resize", onReposition)
      window.removeEventListener("scroll", onReposition, true)
    }
  }, [open])

  if (!TOBYWORLD_ADVISORY.active) return null

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label="Advisory"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#e0b23a]/60 bg-[#001F3F]/80 text-[#e0b23a] backdrop-blur-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e0b23a] ${className}`}
      >
        <Info className="h-4 w-4" aria-hidden />
      </button>
      {open && mounted
        ? createPortal(
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Tobyworld advisory"
              style={{
                position: "fixed",
                top: pos.top,
                left: pos.left,
                width: pos.width,
                maxHeight: pos.maxHeight,
                zIndex: 10000,
              }}
              className="overflow-y-auto overflow-x-hidden shadow-[0_10px_40px_rgba(0,0,0,0.55)]"
            >
              <TobyworldAdvisoryContent onClose={() => setOpen(false)} />
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
