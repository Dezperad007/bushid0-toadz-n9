"use client"

import { useCallback, useEffect, useRef, useState } from "react"

const KEY = "toad-agent-bubble-pos"
const SIZE = 56
const MARGIN = 16
const DRAG_THRESHOLD = 6

export type BubblePos = { side: "left" | "right"; bottom: number }

function clampBottom(bottom: number) {
  if (typeof window === "undefined") return bottom
  return Math.min(Math.max(MARGIN, bottom), window.innerHeight - SIZE - MARGIN)
}

/**
 * Drag-to-move for the floating agent bubble: pointer events (mouse + touch), snaps to the nearest side,
 * stays inside the viewport, remembers its spot in localStorage, and a drag never counts as a tap.
 */
export function useDraggableBubble() {
  const [pos, setPos] = useState<BubblePos>({ side: "left", bottom: MARGIN })
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const start = useRef<{ px: number; py: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null") as BubblePos | null
      if (saved && (saved.side === "left" || saved.side === "right") && Number.isFinite(saved.bottom))
        setPos({ side: saved.side, bottom: clampBottom(saved.bottom) })
    } catch {
      /* storage blocked */
    }
    const onResize = () => setPos((p) => ({ ...p, bottom: clampBottom(p.bottom) }))
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    start.current = { px: e.clientX, py: e.clientY, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }, [])

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const s = start.current
    if (!s) return
    if (!s.moved && Math.hypot(e.clientX - s.px, e.clientY - s.py) < DRAG_THRESHOLD) return
    s.moved = true
    const x = Math.min(Math.max(0, e.clientX - SIZE / 2), window.innerWidth - SIZE)
    const y = Math.min(Math.max(0, e.clientY - SIZE / 2), window.innerHeight - SIZE)
    setDrag({ x, y })
  }, [])

  const end = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const s = start.current
    start.current = null
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (!s?.moved) return
    suppressClick.current = true
    const side = e.clientX < window.innerWidth / 2 ? "left" : "right"
    const next = { side, bottom: clampBottom(window.innerHeight - e.clientY - SIZE / 2) } as BubblePos
    setPos(next)
    setDrag(null)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      /* storage blocked */
    }
  }, [])

  /** Wrap the tap handler: swallows the click that follows a drag. */
  const guardClick = useCallback((fn: () => void) => () => {
    if (suppressClick.current) {
      suppressClick.current = false
      return
    }
    fn()
  }, [])

  const style: React.CSSProperties = drag
    ? { left: drag.x, top: drag.y, transition: "none", touchAction: "none" }
    : {
        [pos.side]: MARGIN,
        bottom: `max(${pos.bottom}px, env(safe-area-inset-bottom))`,
        touchAction: "none",
      }

  return {
    pos,
    dragging: !!drag,
    style,
    handlers: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end },
    guardClick,
  }
}
