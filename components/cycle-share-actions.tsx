"use client"

import { useState } from "react"
import { Check, Share2 } from "lucide-react"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import {
  cycleCastComposeUrl,
  cycleFullShareText,
  cycleShareUrl,
  cycleXIntentUrl,
} from "@/lib/cycle-share"
import type { CycleShareArtVariant, CycleShareEvent, TournamentCycle } from "@/lib/tournament-cycles"

export function CycleShareActions({
  cycleNumber,
  event,
  art,
  cycle,
  title,
  body,
  className = "",
}: {
  cycleNumber: number
  event: CycleShareEvent
  art?: CycleShareArtVariant
  cycle?: Pick<TournamentCycle, "startsAt" | "endsAt" | "potLabel" | "potAmount" | "potToken">
  title?: string
  body?: string
  className?: string
}) {
  const { sdk, isMiniAppEnvironment } = useFarcasterSDK()
  const [copied, setCopied] = useState(false)
  const origin = typeof window !== "undefined" ? window.location.origin : "https://bushidotoadz.world"
  const shareUrl = cycleShareUrl(cycleNumber, event, origin, art)
  const fullText = title && body ? `${title}\n\n${body}` : cycleFullShareText(cycleNumber, event, cycle)
  const sharePayload = `${fullText}\n\n${shareUrl}`

  const postOnX = () => {
    const intent =
      title && body
        ? `https://x.com/intent/tweet?text=${encodeURIComponent(fullText)}&url=${encodeURIComponent(shareUrl)}`
        : cycleXIntentUrl(cycleNumber, event, origin, art, "full", cycle)
    window.open(intent, "_blank", "noopener,noreferrer")
  }

  const postShortOnX = () => {
    window.open(cycleXIntentUrl(cycleNumber, event, origin, art, "short", cycle), "_blank", "noopener,noreferrer")
  }

  const cast = async () => {
    if (isMiniAppEnvironment && sdk?.actions?.composeCast) {
      try {
        await sdk.actions.composeCast({ text: fullText, embeds: [shareUrl] })
        return
      } catch {
        /* fall through to the web composer */
      }
    }
    const compose =
      title && body
        ? `https://farcaster.xyz/~/compose?text=${encodeURIComponent(fullText)}&embeds[]=${encodeURIComponent(shareUrl)}`
        : cycleCastComposeUrl(cycleNumber, event, shareUrl, cycle)
    window.open(compose, "_blank", "noopener,noreferrer")
  }

  const copyFullShare = async () => {
    try {
      await navigator.clipboard.writeText(sharePayload)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  const share = async () => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: title || fullText.split("\n")[0], text: fullText, url: shareUrl })
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
      }
    }
    await copyFullShare()
  }

  return (
    <div className={`flex w-full flex-col gap-2 ${className}`}>
      <button
        type="button"
        onClick={postOnX}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-[#e0b23a] bg-[#e0b23a] px-4 text-sm font-semibold text-[#001F3F] hover:bg-[#f0c75a]"
      >
        Post on X
      </button>
      <button
        type="button"
        onClick={postShortOnX}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-[#e0b23a]/50 px-4 text-sm font-semibold text-[#fff1b8] hover:bg-[#e0b23a]/10"
      >
        Short post on X
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void cast()}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#e0b23a]/50 px-3 text-sm font-semibold text-[#fff1b8] hover:bg-[#e0b23a]/10"
        >
          Cast
        </button>
        <button
          type="button"
          onClick={() => void share()}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[#e0b23a]/50 px-3 text-sm font-semibold text-[#fff1b8] hover:bg-[#e0b23a]/10"
        >
          {copied ? <Check size={16} /> : <Share2 size={16} />}
          {copied ? "Copied" : "Share"}
        </button>
      </div>
      <p role="status" className="sr-only">
        {copied ? "Full share text copied" : ""}
      </p>
    </div>
  )
}
