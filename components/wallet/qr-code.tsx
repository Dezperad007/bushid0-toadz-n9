"use client"

import { useMemo } from "react"
import qrcode from "qrcode-generator"

/** Plain SVG QR (dark modules on a light card so every scanner reads it). */
export function QrCode({ value, size = 208, label }: { value: string; size?: number; label?: string }) {
  const { path, count } = useMemo(() => {
    const qr = qrcode(0, "M")
    qr.addData(value)
    qr.make()
    const n = qr.getModuleCount()
    let d = ""
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`
    return { path: d, count: n }
  }, [value])
  const pad = 2
  return (
    <svg
      role="img"
      aria-label={label ?? "QR code"}
      width={size}
      height={size}
      viewBox={`${-pad} ${-pad} ${count + pad * 2} ${count + pad * 2}`}
      shapeRendering="crispEdges"
      className="rounded-xl bg-[#fbf6e6]"
    >
      <path d={path} fill="#001F3F" />
    </svg>
  )
}
