"use client"

import { useEffect, useId, useState } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { Share2, X } from "lucide-react"
import { CycleShareActions } from "@/components/cycle-share-actions"
import { cycleDisplayName, latestReleasedCycleShareEvent } from "@/lib/tournament-cycles"
import {
  cycleReminderArtVariant,
  cycleShareImageAlt,
  cycleShareImagePath,
  cycleSharePath,
  cycleShareTitle,
} from "@/lib/cycle-share"
import type { CycleShareArtVariant, TournamentCycle } from "@/lib/tournament-cycles"

export function CycleShareTrigger({
  cycle,
  className = "",
}: {
  cycle: TournamentCycle
  state?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const released = latestReleasedCycleShareEvent(cycle)
  const reviewHost =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname.endsWith(".vercel.app"))
  const event = released || (reviewHost ? "countdown" : null)
  const art: CycleShareArtVariant | undefined =
    event === "reminder" ? cycleReminderArtVariant(cycle.cycleNumber, { startsAt: cycle.startsAt }) : undefined
  const sharePath = event ? cycleSharePath(cycle.cycleNumber, event, art) : `/share/cycle/${cycle.cycleNumber}`
  const title = event ? cycleShareTitle(cycle.cycleNumber, event) : cycleDisplayName(cycle.cycleNumber)
  const imagePath = event ? cycleShareImagePath(cycle.cycleNumber, event, art) : "/images/cycle-share.jpg"
  const imageAlt = event ? cycleShareImageAlt(cycle.cycleNumber, event, art) : `${cycleDisplayName(cycle.cycleNumber)} · BushidØ Toadz Tournament Cycles`
  const label = `Share ${cycleDisplayName(cycle.cycleNumber)}`

  useEffect(() => {
    if (!open) return
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  const stop = (ev: React.SyntheticEvent) => {
    ev.preventDefault()
    ev.stopPropagation()
  }

  const modal =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/60 p-3 sm:items-center"
            role="presentation"
            onClick={() => setOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className="w-full max-w-sm rounded-2xl border border-[#e0b23a]/40 bg-[#001F3F] p-4 text-white shadow-[0_0_28px_rgba(224,178,58,0.18)]"
              onClick={(ev) => ev.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-[0.24em] text-[#e0b23a]">{cycleDisplayName(cycle.cycleNumber)}</p>
                  <h2 id={titleId} className="mt-1 text-base font-semibold leading-snug">
                    {title}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close share"
                  onClick={() => setOpen(false)}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-sky-100/70 hover:bg-white/5"
                >
                  <X size={18} />
                </button>
              </div>

              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imagePath}
                alt={imageAlt}
                className="mt-3 aspect-video w-full rounded-xl border border-[#e0b23a]/30 object-cover"
              />

              <div className="mt-3 flex flex-col gap-2">
                {event ? <CycleShareActions cycleNumber={cycle.cycleNumber} event={event} art={art} cycle={cycle} /> : null}
                <Link
                  href={sharePath}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#e0b23a]/35 px-4 text-sm font-semibold text-sky-100/80 hover:bg-white/5"
                >
                  Open full share card
                </Link>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null

  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(ev) => {
          stop(ev)
          setOpen(true)
        }}
        onPointerDown={stop}
        className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#e0b23a]/35 bg-[#001126]/80 text-[#e0b23a] hover:border-[#e0b23a] hover:bg-[#e0b23a]/10 ${className}`}
      >
        <Share2 size={16} aria-hidden="true" />
      </button>
      {modal}
    </>
  )
}
