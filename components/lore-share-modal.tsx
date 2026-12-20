"use client"

import { useState } from "react"
import { Check, Copy, MessageSquare, Send, Share2, X } from "lucide-react"
import { Button } from "@/components/ui/button"

interface LoreShareModalProps {
  isOpen: boolean
  onClose: () => void
  shareText: string
  shareUrl: string
  onCast?: (text: string, embeds: string[]) => Promise<boolean>
  inMiniApp?: boolean
  onShared?: () => void | Promise<void>
}

export function LoreShareModal({
  isOpen,
  onClose,
  shareText,
  shareUrl,
  onCast,
  inMiniApp = false,
  onShared,
}: LoreShareModalProps) {
  const [copied, setCopied] = useState(false)
  if (!isOpen) return null

  const fullText = shareText.includes(shareUrl) ? shareText : `${shareText}\n\n${shareUrl}`
  const showNativeShare = !inMiniApp && typeof navigator !== "undefined" && typeof navigator.share === "function"

  const markShared = async () => {
    try {
      await onShared?.()
    } catch {
      /* sharing already happened; points are best-effort */
    }
  }

  const handlePost = async () => {
    const url = `https://x.com/intent/post?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`
    window.open(url, "_blank", "noopener,noreferrer")
    await markShared()
  }

  const handleCast = async () => {
    if (onCast && (await onCast(shareText, [shareUrl]).catch(() => false))) {
      await markShared()
      return
    }
    const castUrl = `https://farcaster.xyz/~/compose?text=${encodeURIComponent(shareText)}&embeds[]=${encodeURIComponent(shareUrl)}`
    window.open(castUrl, "_blank", "noopener,noreferrer")
    await markShared()
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      await markShared()
    } catch (err) {
      console.error("Copy failed:", err)
    }
  }

  const handleNativeShare = async () => {
    if (!navigator.share) return handleCopy()
    try {
      await navigator.share({ title: "🌀 bushidØ toadz · three elements, one pond", text: shareText, url: shareUrl })
      await markShared()
    } catch (err) {
      if ((err as { name?: string } | null)?.name !== "AbortError") await handleCopy()
    }
  }

  const handleTelegram = async () => {
    const url = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`
    window.open(url, "_blank", "noopener,noreferrer")
    await markShared()
  }

  return (
    <div
      className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lore-app-share-title"
    >
      <div className="relative max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#e0b23a]/40 bg-[#001F3F] p-5 shadow-[0_0_40px_rgba(224,178,58,0.12)] sm:p-6">
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 rounded-full p-1.5 text-sky-200/70 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e0b23a]"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 text-center">
          <p className="text-xs uppercase tracking-[0.2em] text-[#e0b23a]">three elements, one pond</p>
          <h3 id="lore-app-share-title" className="mt-1 text-xl font-bold text-white">
            Spread Toad Lore
          </h3>
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/bushido-toadz-og.jpg"
          alt="BushidØ Toadz share card"
          className="mb-4 aspect-[3/2] w-full rounded-xl border border-[#e0b23a]/30 object-cover"
        />

        <div className="flex flex-col gap-2.5">
          <Button onClick={handlePost} className="metal-gold min-h-12 w-full rounded-xl py-4 text-base font-semibold">
            Post on X
          </Button>
          <Button onClick={handleCast} className="metal-blue min-h-11 w-full rounded-xl py-3 font-medium">
            <MessageSquare className="mr-2 h-4 w-4" />
            Cast
          </Button>
          <div className="grid grid-cols-2 gap-2.5">
            {showNativeShare ? (
              <Button onClick={handleNativeShare} className="metal-blue min-h-11 w-full rounded-xl py-3 font-medium">
                <Share2 className="mr-2 h-4 w-4" />
                Share
              </Button>
            ) : (
              <Button onClick={handleCopy} className="metal-blue min-h-11 w-full rounded-xl py-3 font-medium">
                {copied ? (
                  <>
                    <Check className="mr-2 h-4 w-4 text-[#e0b23a]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="mr-2 h-4 w-4" />
                    Copy
                  </>
                )}
              </Button>
            )}
            <Button onClick={handleTelegram} className="metal-blue min-h-11 w-full rounded-xl py-3 font-medium">
              <Send className="mr-2 h-4 w-4" />
              Telegram
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
