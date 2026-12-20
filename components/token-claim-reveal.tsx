"use client"

import Image from "next/image"
import { getTokenVisual, formatTokenAmount, formatUsd } from "@/lib/token-visuals"

type Props = {
  symbol: string
  amount: number
  usdValue: number
  /** Compact variant for tighter spaces. */
  size?: "md" | "lg"
  /** Optional source label under the USD figure, e.g. "claim mark". */
  usdCaption?: string
}

// Fixed burst vectors so particles fan out evenly around the artwork.
const BURST = [
  { tx: "-70px", ty: "-58px" },
  { tx: "72px", ty: "-52px" },
  { tx: "-84px", ty: "22px" },
  { tx: "86px", ty: "30px" },
  { tx: "-26px", ty: "-88px" },
  { tx: "34px", ty: "80px" },
]

/**
 * Animated claim reveal. Each token gets its own motion signature
 * (hop / sway / rotate / ascend) plus matching rings and particles.
 */
export function TokenClaimReveal({ symbol, amount, usdValue, size = "lg", usdCaption }: Props) {
  const visual = getTokenVisual(symbol)
  const box = size === "lg" ? 168 : 128
  const art = size === "lg" ? 120 : 92

  return (
    <div className="flex flex-col items-center">
      {/* Stage: glow + shimmer + rings + particles + artwork */}
      <div className="relative flex items-center justify-center" style={{ width: box, height: box }}>
        {/* Radial glow */}
        <div
          className="absolute inset-0 rounded-full blur-xl"
          style={{ background: `radial-gradient(circle, ${visual.glow} 0%, transparent 70%)` }}
          aria-hidden="true"
        />

        {/* Rotating conic shimmer */}
        <div
          className="reveal-shimmer absolute rounded-full opacity-40"
          style={{
            width: box,
            height: box,
            background: `conic-gradient(from 0deg, transparent 0%, ${visual.accentSoft} 18%, transparent 38%, transparent 100%)`,
            maskImage: "radial-gradient(circle, transparent 52%, black 62%, black 74%, transparent 80%)",
            WebkitMaskImage: "radial-gradient(circle, transparent 52%, black 62%, black 74%, transparent 80%)",
          }}
          aria-hidden="true"
        />

        {/* Two staggered expanding rings */}
        {[0, 1].map((i) => (
          <div
            key={`ring-${i}`}
            className="reveal-ring absolute rounded-full"
            style={{
              width: box * 0.72,
              height: box * 0.72,
              border: `2px solid ${visual.accent}`,
              animationDelay: `${i * 1.1}s`,
            }}
            aria-hidden="true"
          />
        ))}

        {/* Particle burst */}
        {BURST.map((p, i) => (
          <span
            key={`p-${i}`}
            className="reveal-particle absolute text-sm font-bold"
            style={
              {
                color: i % 2 === 0 ? visual.accent : visual.accentSoft,
                animationDelay: `${i * 0.18}s`,
                "--tx": p.tx,
                "--ty": p.ty,
              } as React.CSSProperties
            }
            aria-hidden="true"
          >
            {visual.particles[i % visual.particles.length]}
          </span>
        ))}

        {/* Artwork: drop-in wrapper, token-specific idle motion inside.
            The source PNGs have opaque white backgrounds, so they sit inside a
            deliberate framed medallion/card rather than floating on the dark bg. */}
        <div className="reveal-drop relative" style={{ width: art, height: art }}>
          <div className={`reveal-${visual.motion} relative h-full w-full`}>
            <div
              className={`h-full w-full overflow-hidden ${visual.frame === "circle" ? "rounded-full" : "rounded-xl"}`}
              style={{
                border: `3px solid ${visual.accent}`,
                boxShadow: `0 0 18px ${visual.glow}, inset 0 0 12px rgba(0,0,0,0.15)`,
                background: "#ffffff",
              }}
            >
              <Image
                src={visual.image || "/placeholder.svg"}
                alt={`${visual.displayName} token`}
                width={art}
                height={art}
                className={`h-full w-full ${visual.frame === "circle" ? "scale-110 object-contain" : "object-cover"}`}
                priority
                unoptimized
              />
            </div>
          </div>
        </div>
      </div>

      {/* Token name + tagline */}
      <div className="reveal-rise mt-1 text-center" style={{ animationDelay: "0.5s" }}>
        <p className="font-serif text-base font-bold tracking-wide" style={{ color: "#e0b23a" }}>
          {visual.displayName}
        </p>
        <p className="text-[11px] italic text-gray-400">{visual.tagline}</p>
      </div>

      {/* Amount + USD value, both to three decimals */}
      <div className="reveal-rise mt-2 text-center" style={{ animationDelay: "0.7s" }}>
        <p className="font-mono text-xl font-bold text-white">
          {formatTokenAmount(amount)} <span className="text-sm text-gray-300">{visual.displayName}</span>
        </p>
        <p className="font-mono text-sm" style={{ color: "#ffe9a8" }}>
          {formatUsd(usdValue)}
        </p>
        {usdCaption ? <p className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-gray-400">{usdCaption}</p> : null}
      </div>
    </div>
  )
}
