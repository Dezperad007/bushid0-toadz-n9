"use client"

import { useState, useEffect } from "react"
import { X, Copy, Check, MessageSquare, Share2, Shuffle, Eye, EyeOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DAILY_MESSAGES, dailyMessageIndex,
  LORE_RIDDLES,
  pickDailyRiddle,
  riddleImageUrl,
  riddleShareText,
  riddleShareUrl,
  utcDayNumber,
} from "@/lib/toby-lore"

interface NotificationShareModalProps {
  isOpen: boolean
  onClose: () => void
  /** UTC day number carried from the notification tap (`?d=`); defaults to today. */
  seed?: number | null
  /** In-app cast composer (Farcaster / Base App). Return true if it handled the cast. */
  onCast?: (text: string, embeds: string[]) => Promise<boolean>
  /** Inside a Farcaster / Base mini app the webview's share sheet is unreliable, so offer Copy instead. */
  inMiniApp?: boolean
}

export function NotificationShareModal({ isOpen, onClose, seed, onCast, inMiniApp = false }: NotificationShareModalProps) {
  const [day, setDay] = useState(0)
  const [riddleIndex, setRiddleIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    // Evaluated at open time on the client, never at build time, so it always tracks the current UTC day.
    const d = typeof seed === "number" && Number.isFinite(seed) ? seed : utcDayNumber()
    setDay(d)
    setRiddleIndex(pickDailyRiddle(d).index)
    setRevealed(false)
    setCopied(false)
  }, [isOpen, seed])

  if (!isOpen) return null

  const riddle = LORE_RIDDLES[riddleIndex]
  const daily = DAILY_MESSAGES[dailyMessageIndex(day)]
  const appUrl = typeof window !== "undefined" ? window.location.origin : "https://bushidotoadz.world"
  const shareUrl = riddleShareUrl(riddle, appUrl)
  const shareText = riddleShareText(riddle)
  const fullText = riddleShareText(riddle, shareUrl)
  const imageUrl = riddleImageUrl(riddle)

  const nextRiddle = () => {
    setRiddleIndex((i) => (i + 1) % LORE_RIDDLES.length)
    setRevealed(false)
    setCopied(false)
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error("Copy failed:", err)
    }
  }

  const handleCast = async () => {
    if (onCast && (await onCast(shareText, [shareUrl]).catch(() => false))) return
    const castUrl = `https://farcaster.xyz/~/compose?text=${encodeURIComponent(shareText)}&embeds[]=${encodeURIComponent(shareUrl)}`
    window.open(castUrl, "_blank", "noopener,noreferrer")
  }

  const handlePost = () => {
    const url = `https://x.com/intent/post?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`
    window.open(url, "_blank", "noopener,noreferrer")
  }

  const handleNativeShare = async () => {
    if (!navigator.share) return handleCopy()
    try {
      await navigator.share({ title: `${riddle.emoji} a riddle from the sacred pond`, text: shareText, url: shareUrl })
    } catch (err) {
      // A dismissed sheet is fine; anything else (blocked webview, unsupported) falls back to copying.
      if ((err as { name?: string } | null)?.name !== "AbortError") await handleCopy()
    }
  }

  const showNativeShare = !inMiniApp && typeof navigator !== "undefined" && typeof navigator.share === "function"

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lore-share-title"
    >
      <div className="relative max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#e0b23a]/40 bg-[#001126] p-5 shadow-[0_0_40px_rgba(224,178,58,0.12)] sm:p-6">
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 rounded-full p-1.5 text-sky-200/70 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e0b23a]"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 text-center">
          <p className="text-xs uppercase tracking-[0.2em] text-[#e0b23a]">{daily.title}</p>
          <h3 id="lore-share-title" className="mt-1 text-xl font-bold text-white">
            {riddle.emoji} {riddle.title}
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-sky-100/70">{daily.body}</p>
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl}
          alt={`Artwork for the riddle "${riddle.title}"`}
          className="mb-4 aspect-[3/2] w-full rounded-xl border border-sky-400/20 object-cover"
        />

        <div className="mb-4 rounded-xl border border-sky-400/25 bg-[#0a2a52]/50 p-4">
          <p className="text-sm italic leading-relaxed text-sky-50">{riddle.riddle}</p>

          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setRevealed((r) => !r)}
              aria-expanded={revealed}
              className="inline-flex items-center gap-1.5 text-xs text-[#e0b23a] transition-colors hover:text-[#fff1b8]"
            >
              {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {revealed ? "Hide answer" : "Reveal answer"}
            </button>
            <button
              type="button"
              onClick={nextRiddle}
              className="inline-flex items-center gap-1.5 text-xs text-sky-200/70 transition-colors hover:text-white"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Another riddle
            </button>
          </div>

          {revealed && (
            <p className="mt-3 border-t border-sky-400/20 pt-3 text-sm text-[#fff1b8]" aria-live="polite">
              ⛩️ beneath the torii: <span className="font-semibold">{riddle.answer}</span>
            </p>
          )}
        </div>

        <p className="mb-4 text-center text-xs text-sky-100/50">
          share the riddle. keep the answer. 🤫 let the pond decide who is bushido.
        </p>

        <div className="flex flex-col gap-2.5">
          <Button onClick={handleCast} className="metal-gold w-full rounded-xl py-3 font-semibold">
            <MessageSquare className="mr-2 h-4 w-4" />
            Cast the Riddle
          </Button>
          <div className="grid grid-cols-2 gap-2.5">
            <Button onClick={handlePost} className="metal-blue w-full rounded-xl py-3 font-medium">
              Post on X
            </Button>
            {showNativeShare ? (
              <Button onClick={handleNativeShare} className="metal-blue w-full rounded-xl py-3 font-medium">
                <Share2 className="mr-2 h-4 w-4" />
                Share
              </Button>
            ) : (
              <Button onClick={handleCopy} className="metal-blue w-full rounded-xl py-3 font-medium">
                {copied ? (
                  <>
                    <Check className="mr-2 h-4 w-4 text-[#e0b23a]" />
                    Copied 📜
                  </>
                ) : (
                  <>
                    <Copy className="mr-2 h-4 w-4" />
                    Copy
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
