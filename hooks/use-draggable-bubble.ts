"use client"

import { useCallback, useEffect, useRef, useState } from "react"

const KEY = "toad-agent-bubble-pos"
const SIZE = 56
const MARGIN = 16
const DRAG_THRESHOLD = 8

export type BubblePos = { side: "left" | "right"; bottom: number }

function clampBottom(bottom: number) {
  if (typeof window === "undefined" || !Number.isFinite(bottom)) return MARGIN
  const max = Math.max(MARGIN, window.innerHeight - SIZE - MARGIN)
  return Math.min(Math.max(MARGIN, bottom), max)
}

/**
 * Drag-to-move for the floating agent bubble: pointer events (mouse + touch), snaps to the nearest side,
 * stays inside the viewport, remembers its spot in localStorage, and a drag never counts as a tap.
 */
export function useDraggableBubble() {
  const [pos, setPos] = useState<BubblePos>({ side: "left", bottom: MARGIN })
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const start = useRef<{ px: number; py: number; moved: boolean; id: number } | null>(null)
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

  // Window-level move/up listeners for the active press. No pointer capture: capturing retargets the click to the
  // wrapper (so the button inside never opened the chat), and element-level moves are lost when a fast drag
  // leaves the 56px bubble before the threshold is crossed.
  const detach = useRef<(() => void) | null>(null)
  useEffect(() => () => detach.current?.(), [])

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    detach.current?.()
    suppressClick.current = false
    const s = { px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, id: e.pointerId }
    start.current = s

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== s.id) return
      if (!s.moved && Math.hypot(ev.clientX - s.px, ev.clientY - s.py) < DRAG_THRESHOLD) return
      s.moved = true
      s.lx = ev.clientX
      s.ly = ev.clientY
      if (ev.cancelable) ev.preventDefault()
      const x = Math.min(Math.max(0, ev.clientX - SIZE / 2), window.innerWidth - SIZE)
      const y = Math.min(Math.max(0, ev.clientY - SIZE / 2), window.innerHeight - SIZE)
      setDrag({ x, y })
    }
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== s.id) return
      cleanup()
      start.current = null
      if (!s.moved) return
      // Swallow only the click that immediately follows this drag; never let the flag linger to eat a later tap.
      suppressClick.current = true
      window.setTimeout(() => {
        suppressClick.current = false
      }, 400)
      // pointercancel can report 0,0, so settle on the last real position.
      const cx = ev.type === "pointercancel" ? s.lx : ev.clientX
      const cy = ev.type === "pointercancel" ? s.ly : ev.clientY
      const next: BubblePos = {
        side: cx < window.innerWidth / 2 ? "left" : "right",
        bottom: clampBottom(window.innerHeight - cy - SIZE / 2),
      }
      setPos(next)
      setDrag(null)
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        /* storage blocked */
      }
    }
    const cleanup = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", finish)
      detach.current = null
    }
    window.addEventListener("pointermove", move, { passive: false })
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", finish)
    detach.current = cleanup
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
    handlers: { onPointerDown },
    guardClick,
  }
}
