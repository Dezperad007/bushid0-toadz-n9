"use client"

import { useEffect, useMemo, useState } from "react"
import { letterFallback, pinnedLogo, publicLogoUrl } from "@/lib/token-logos"

/** @deprecated Prefer pinnedLogo(); kept so existing tests can find the lore pin. */
export const TOKEN_LOGO_OVERRIDES: Record<string, string> = {
  "0xb8d98a102b0079b69ffbc760c8d857a31653e56e": "/tokens/toby.png",
  "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f": "/tokens/taboshi-leaf.png",
  "0x6d96f18f00b815b2109a3766e79f6a7ad7785624": "/tokens/patience-triangle.png",
  "0x28736234cb2d7b305ce07157f6bc07daca08f3b7": "/tokens/bushid0toadz7.png",
}

/**
 * Image candidates for a Base token: pinned lore art, the API-provided logo
 * (usually the same-origin resolver), then the generic /api/wallet/logo route.
 */
export function tokenLogoCandidates(address: string | null | undefined, given?: string | null): string[] {
  const a = (address ?? "").trim()
  const out: string[] = []
  const pin = a ? pinnedLogo(a) : null
  if (pin) {
    if (pin.startsWith("/")) return [pin]
    out.push(pin)
  }
  if (given) out.push(given)
  if (a) {
    const resolver = publicLogoUrl(a)
    if (!out.includes(resolver)) out.push(resolver)
  }
  return [...new Set(out)]
}

function Monogram({ symbol, isNative, size, className }: { symbol: string; isNative?: boolean; size: number; className: string }) {
  return (
    <span
      style={{ width: size, height: size, fontSize: Math.max(8, size * 0.38) }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[#001F3F] font-semibold text-[#e0b23a] ring-1 ring-[#e0b23a]/40 ${className}`}
      aria-hidden
    >
      {letterFallback(symbol, isNative)}
    </span>
  )
}

/** Token image with address-keyed fallbacks and a gold-on-navy monogram as last resort. */
export function TokenLogo({
  address,
  logo,
  symbol,
  size = 24,
  className = "",
  isNative = false,
}: {
  address: string | null | undefined
  logo?: string | null
  symbol: string
  size?: number
  className?: string
  isNative?: boolean
}) {
  const candidates = useMemo(() => tokenLogoCandidates(address, logo), [address, logo])
  const [i, setI] = useState(0)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    setI(0)
    setLoaded(false)
  }, [candidates])
  const src = candidates[i]
  const style = { width: size, height: size }
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={style}>
      <Monogram symbol={symbol} isNative={isNative} size={size} className="absolute inset-0" />
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote token art from many hosts, with onError fallback
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          style={style}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false)
            setI((n) => n + 1)
          }}
          className={`relative z-[1] h-full w-full rounded-full object-cover ${loaded ? "opacity-100" : "opacity-0"}`}
        />
      ) : null}
    </span>
  )
}
