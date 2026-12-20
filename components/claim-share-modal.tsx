"use client"

import { useState } from "react"
import { Check, Copy, Download, MessageSquare, Send, Share2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { claimShareText, claimShareUrl, parseClaimShare } from "@/lib/claim-share"

interface ClaimShareModalProps {
  isOpen: boolean
  onClose: () => void
  symbol: string
  amount: number
  usd: number
  pointsHint?: boolean
  onCast?: (text: string, embeds: string[]) => Promise<boolean>
  inMiniApp?: boolean
  onShared?: () => void | Promise<void>
}

export function ClaimShareModal({
  isOpen,
  onClose,
  symbol,
  amount,
  usd,
  pointsHint = false,
  onCast,
  inMiniApp = false,
  onShared,
}: ClaimShareModalProps) {
  const [copied, setCopied] = useState(false)
  if (!isOpen) return null

  const parsed = parseClaimShare({ symbol, amount, usd })
  const appUrl = typeof window !== "undefined" ? window.location.origin : "https://bushidotoadz.world"
  const shareUrl = claimShareUrl(parsed, appUrl)
  const shareText = claimShareText(parsed)
  const fullText = `${shareText}\n\n${shareUrl}`
  const imageUrl = parsed.hasClaim
    ? `/share/claim/og?symbol=${encodeURIComponent(parsed.visual.symbol)}&amount=${parsed.amount.toFixed(3)}&usd=${parsed.usd.toFixed(3)}`
    : "/bushido-toadz-og.jpg"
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
      await navigator.share({ title: "ᛟ elemental claim · bushidØ toadz", text: shareText, url: shareUrl })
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

  const handleSave = async () => {
    try {
      const res = await fetch(imageUrl)
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = href
      a.download = `bushido-toadz-claim-${parsed.visual.symbol.toLowerCase()}.png`
      a.click()
      URL.revokeObjectURL(href)
    } catch (err) {
      console.error("Save image failed:", err)
      window.open(imageUrl, "_blank", "noopener,noreferrer")
    }
  }

  return (
    <div
      className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="claim-share-title"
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
          <p className="text-xs uppercase tracking-[0.2em] text-[#e0b23a]">ᛟ elemental claim</p>
          <h3 id="claim-share-title" className="mt-1 text-xl font-bold text-white">
            Share your claim
          </h3>
          {pointsHint ? (
            <p className="mt-2 text-sm text-[#e0b23a]">+75 points once per day for spreading the word.</p>
          ) : null}
        </div>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl}
          alt={`${parsed.visual.displayName} claim card`}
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
          <Button
            onClick={handleSave}
            className="min-h-11 w-full rounded-xl border border-[#e0b23a]/40 bg-transparent py-3 text-sm font-medium text-[#e0b23a] hover:bg-[#e0b23a]/10"
          >
            <Download className="mr-2 h-4 w-4" />
            Save image
          </Button>
        </div>
      </div>
    </div>
  )
}
