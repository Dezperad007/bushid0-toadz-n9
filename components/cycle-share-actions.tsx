"use client"

import { useState } from "react"
import { Check, Copy, Share2 } from "lucide-react"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import {
  cycleCastComposeUrl,
  cycleCastText,
  cycleShareTitle,
  cycleShareUrl,
  cycleXIntentUrl,
} from "@/lib/cycle-share"
import type { CycleShareArtVariant, CycleShareEvent } from "@/lib/tournament-cycles"

export function CycleShareActions({
  cycleNumber,
  event,
  art,
  className = "",
}: {
  cycleNumber: number
  event: CycleShareEvent
  art?: CycleShareArtVariant
  className?: string
}) {
  const { sdk, isMiniAppEnvironment } = useFarcasterSDK()
  const [copied, setCopied] = useState(false)
  const origin = typeof window !== "undefined" ? window.location.origin : "https://bushidotoadz.world"
  const shareUrl = cycleShareUrl(cycleNumber, event, origin, art)
  const title = cycleShareTitle(cycleNumber, event)
  const castText = cycleCastText(cycleNumber, event)

  const postOnX = () => {
    window.open(cycleXIntentUrl(cycleNumber, event, origin, art), "_blank", "noopener,noreferrer")
  }

  const cast = async () => {
    if (isMiniAppEnvironment && sdk?.actions?.composeCast) {
      try {
        await sdk.actions.composeCast({ text: castText, embeds: [shareUrl] })
        return
      } catch {
        /* fall through to the web composer */
      }
    }
    window.open(cycleCastComposeUrl(cycleNumber, event, shareUrl), "_blank", "noopener,noreferrer")
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  const share = async () => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text: castText, url: shareUrl })
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
      }
    }
    await copyLink()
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
          {copied ? "Link copied" : "Share"}
        </button>
      </div>
      {copied ? (
        <p role="status" className="text-center text-xs text-[#e0b23a]">
          Link copied
        </p>
      ) : null}
    </div>
  )
}
