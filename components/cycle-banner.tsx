"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { CycleShareTrigger } from "@/components/cycle-share-trigger"
import { cycleDisplayName, defaultCycle1, formatPotDisplay, liveCycleState, timeRemaining, type TournamentCycle } from "@/lib/tournament-cycles"

type Meta = {
  cycle: TournamentCycle
  state: string
  countdown: { display: string }
  potDisplay: string
}

export function CycleBanner({ href = "/leaderboard?tab=cycle" }: { href?: string }) {
  const fallback = defaultCycle1()
  const [meta, setMeta] = useState<Meta>({
    cycle: fallback,
    state: liveCycleState(fallback),
    countdown: timeRemaining(fallback),
    potDisplay: formatPotDisplay(fallback),
  })

  useEffect(() => {
    let cancelled = false
    void fetch("/api/tournament?meta=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.cycle) return
        setMeta({
          cycle: data.cycle,
          state: data.state,
          countdown: data.countdown,
          potDisplay: data.potDisplay,
        })
      })
      .catch(() => {})
    const tick = window.setInterval(() => {
      setMeta((prev) => ({ ...prev, countdown: timeRemaining(prev.cycle), state: liveCycleState(prev.cycle) }))
    }, 1000)
    return () => {
      cancelled = true
      window.clearInterval(tick)
    }
  }, [])

  const live = meta.state === "active"
  const label = live ? "Live" : meta.state === "upcoming" ? "Upcoming" : "Sealed"

  return (
    <div className="flex w-full items-start gap-1 overflow-hidden rounded-xl border border-[#e0b23a]/50 bg-[#001F3F]/85 px-3 py-2 shadow-[0_0_18px_rgba(224,178,58,0.12)]">
      <Link href={href} className="min-w-0 flex-1 py-1 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.28em] text-[#e0b23a]">{cycleDisplayName(meta.cycle.cycleNumber)} · of 7</p>
            <p className="truncate font-serif text-base font-semibold text-white">{cycleDisplayName(meta.cycle.cycleNumber)}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-sky-100/70 text-pretty">
              Play Super Toby, stack points, claim drips. Top 3 split the Toad Hoard 50/30/20.
            </p>
          </div>
          <div className="shrink-0 text-right">
            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${live ? "bg-[#e0b23a] text-[#001F3F]" : "border border-[#e0b23a]/40 text-[#e0b23a]"}`}>
              {label}
            </span>
            <p className="mt-1 whitespace-nowrap text-[11px] tabular-nums text-sky-100/70" suppressHydrationWarning>
              {meta.countdown.display}
            </p>
            <p className="text-[11px] text-[#e0b23a]">Toad Hoard {meta.potDisplay}</p>
          </div>
        </div>
      </Link>
      <CycleShareTrigger cycle={meta.cycle} state={meta.state} className="mt-0.5 shrink-0" />
    </div>
  )
}
