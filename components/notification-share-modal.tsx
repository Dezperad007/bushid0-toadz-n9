"use client"

import { useState, useEffect } from "react"
import { X, Copy, Check, MessageSquare, Share2, Shuffle, Eye, EyeOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DAILY_MESSAGES, LORE_RIDDLES, pickDailyMessage, pickRiddle, riddleShareText } from "@/lib/toby-lore"

interface NotificationShareModalProps {
  isOpen: boolean
  onClose: () => void
  /** Message index carried from the notification tap (`?m=`), used to pick the day's riddle. */
  seed?: number | null
}

export function NotificationShareModal({ isOpen, onClose, seed }: NotificationShareModalProps) {
  const [riddleIndex, setRiddleIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    const base = typeof seed === "number" && Number.isFinite(seed) ? seed : pickDailyMessage().index
    setRiddleIndex(pickRiddle(base).index)
    setRevealed(false)
    setCopied(false)
  }, [isOpen, seed])

  if (!isOpen) return null

  const riddle = LORE_RIDDLES[riddleIndex]
  const daily = typeof seed === "number" && DAILY_MESSAGES[seed] ? DAILY_MESSAGES[seed] : pickDailyMessage().message
  const appUrl = typeof window !== "undefined" ? window.location.origin : "https://bushid0toadtracker.vercel.app"
  const shareText = riddleShareText(riddle, appUrl)

  const nextRiddle = () => {
    setRiddleIndex((i) => (i + 1) % LORE_RIDDLES.length)
    setRevealed(false)
    setCopied(false)
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error("Copy failed:", err)
    }
  }

  const handleCast = () => {
    const castUrl = `https://warpcast.com/~/compose?text=${encodeURIComponent(shareText)}`
    window.open(castUrl, "_blank", "noopener,noreferrer")
  }

  const handleNativeShare = async () => {
    if (!navigator.share) return handleCopy()
    try {
      await navigator.share({ title: "A riddle from the pond", text: shareText })
    } catch {
      // user dismissed the share sheet
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lore-share-title"
    >
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-md w-full p-6 relative">
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 text-zinc-500 hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="text-center mb-5">
          <p className="text-xs uppercase tracking-[0.2em] text-emerald-400">{daily.title}</p>
          <h3 id="lore-share-title" className="text-xl font-bold text-white mt-1">
            A Riddle from the Pond
          </h3>
          <p className="text-sm text-zinc-400 mt-2 leading-relaxed">{daily.body}</p>
        </div>

        <div className="bg-zinc-800/50 border border-zinc-700 rounded-xl p-4 mb-4">
          <p className="text-sm text-zinc-200 leading-relaxed italic">{riddle.riddle}</p>

          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setRevealed((r) => !r)}
              className="inline-flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 transition-colors"
            >
              {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {revealed ? "Hide answer" : "Reveal answer"}
            </button>
            <button
              type="button"
              onClick={nextRiddle}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Another riddle
            </button>
          </div>

          {revealed && (
            <p className="mt-3 text-sm text-emerald-300 border-t border-zinc-700 pt-3">
              Beneath the torii: <span className="font-semibold">{riddle.answer}</span>
            </p>
          )}
        </div>

        <p className="text-xs text-zinc-500 mb-4 text-center">
          Share the riddle, keep the answer. Let the pond decide who is bushido.
        </p>

        <div className="flex flex-col gap-3">
          <Button onClick={handleCast} className="w-full bg-purple-600 hover:bg-purple-500 text-white font-medium py-3 rounded-xl">
            <MessageSquare className="w-4 h-4 mr-2" />
            Cast the Riddle
          </Button>

          {typeof navigator !== "undefined" && "share" in navigator && (
            <Button onClick={handleNativeShare} className="w-full bg-blue-600 hover:bg-blue-500 text-white font-medium py-3 rounded-xl">
              <Share2 className="w-4 h-4 mr-2" />
              Share
            </Button>
          )}

          <Button
            onClick={handleCopy}
            variant="outline"
            className="w-full border-zinc-700 hover:bg-zinc-800 text-white font-medium py-3 rounded-xl"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 mr-2 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 mr-2" />
                Copy to Clipboard
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
