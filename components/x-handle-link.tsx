"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"

export function XHandleLink() {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted) return null

  return createPortal(
    <a
      href="https://x.com/Bushid0toadz7"
      target="_blank"
      rel="noopener noreferrer"
      id="x-handle-link"
      style={{
        position: "fixed",
        bottom: "calc(6px + env(safe-area-inset-bottom))",
        right: "calc(6px + env(safe-area-inset-right))",
        zIndex: 99999,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "3px",
        background: "rgba(0,0,0,0.55)",
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)",
        border: "1px solid rgba(255,255,255,0.15)",
        borderRadius: "9999px",
        padding: "8px 12px",
        color: "rgba(255,255,255,0.55)",
        fontSize: "9px",
        lineHeight: "1",
        textDecoration: "none",
        boxShadow: "0 2px 8px rgba(0,0,0,0.4)",
        pointerEvents: "auto",
        whiteSpace: "nowrap",
        overflow: "visible",
        maxWidth: "none",
        width: "auto",
        boxSizing: "content-box",
        fontFamily: "system-ui, -apple-system, sans-serif",
        letterSpacing: "0.2px",
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width="8"
        height="8"
        aria-hidden="true"
        style={{
          width: "8px",
          height: "8px",
          minWidth: "8px",
          minHeight: "8px",
          maxWidth: "8px",
          maxHeight: "8px",
          fill: "currentColor",
          flexShrink: 0,
          display: "inline-block",
        }}
      >
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
      <span
        style={{
          whiteSpace: "nowrap",
          fontSize: "8px",
          lineHeight: "1",
        }}
      >
        @Bushid0toadz7
      </span>
    </a>,
    document.body
  )
}
