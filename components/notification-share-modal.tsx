"use client"

import { useState, useEffect } from "react"
import { X, Copy, Check, MessageSquare, Share2 } from "lucide-react"
import { Button } from "@/components/ui/button"

interface NotificationShareModalProps {
  isOpen: boolean
  onClose: () => void
  message?: string
}

// Mystical notification messages for sharing
const MYSTICAL_MESSAGES = [
  "The ancient scroll glows faintly... your points await gathering beneath the mist.",
  "A whisper through the reeds: the elements stir. Reveal today's hidden data before the fog returns.",
  "The elemental dice have been reforged. Return to the sacred tracker and test your fortune.",
  "Something moves beneath still water. The toads sense unclaimed points rippling through the chain.",
  "Dawn breaks over the marshlands. New mysteries inscribed in the ledger await your discovery.",
  "The three elements pulse in rhythm. TOBY, TABOSHI, PATIENCE -- one calls your name today.",
  "An ancient toad carved this truth: those who return daily inherit the deepest treasures.",
  "The mist parts to reveal a hidden path. Your daily gathering awaits at the end of the trail.",
  "The council of elders left something for you at the gate. Return to the tracker to claim it.",
  "Stars align above the sacred pond. The cosmos whispers: today's points hold unusual power.",
]

function getRandomMessage(): string {
  return MYSTICAL_MESSAGES[Math.floor(Math.random() * MYSTICAL_MESSAGES.length)]
}

export function NotificationShareModal({ isOpen, onClose, message }: NotificationShareModalProps) {
  const [copied, setCopied] = useState(false)
  const [shareMessage, setShareMessage] = useState(message || "")
  
  useEffect(() => {
    if (isOpen && !message) {
      setShareMessage(getRandomMessage())
    } else if (message) {
      setShareMessage(message)
    }
  }, [isOpen, message])
  
  if (!isOpen) return null
  
  const baseUrl = typeof window !== "undefined" ? window.location.origin : "https://bushidotoadz.world"
  const fullShareText = `${shareMessage}\n\nJoin the Bushido Toadz at ${baseUrl}`
  
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullShareText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error("Copy failed:", err)
    }
  }
  
  const handleCastToWarpcast = () => {
    const warpcastUrl = `https://warpcast.com/~/compose?text=${encodeURIComponent(fullShareText)}`
    window.open(warpcastUrl, "_blank", "noopener,noreferrer")
  }
  
  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Bushido Toadz",
          text: fullShareText,
          url: baseUrl,
        })
      } catch (err) {
        // User cancelled or share failed
        console.log("Share cancelled or failed:", err)
      }
    } else {
      // Fallback to copy
      handleCopy()
    }
  }
  
  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-md w-full p-6 relative">
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-zinc-500 hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
        
        {/* Header */}
        <div className="text-center mb-6">
          <div className="w-16 h-16 bg-emerald-600/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <Share2 className="w-8 h-8 text-emerald-400" />
          </div>
          <h3 className="text-xl font-bold text-white">Share This Moment</h3>
          <p className="text-sm text-zinc-500 mt-1">Spread the word to fellow toads</p>
        </div>
        
        {/* Message Preview */}
        <div className="bg-zinc-800/50 border border-zinc-700 rounded-xl p-4 mb-6">
          <p className="text-sm text-zinc-300 leading-relaxed">{shareMessage}</p>
          <p className="text-xs text-emerald-400 mt-3">Join the Bushido Toadz at {baseUrl}</p>
        </div>
        
        {/* Share Actions */}
        <div className="space-y-3">
          {/* Cast to Warpcast */}
          <Button
            onClick={handleCastToWarpcast}
            className="w-full bg-purple-600 hover:bg-purple-500 text-white font-medium py-3 rounded-xl"
          >
            <MessageSquare className="w-4 h-4 mr-2" />
            Cast to Warpcast
          </Button>
          
          {/* Native Share (mobile) */}
          {typeof navigator !== "undefined" && navigator.share && (
            <Button
              onClick={handleNativeShare}
              className="w-full bg-blue-600 hover:bg-blue-500 text-white font-medium py-3 rounded-xl"
            >
              <Share2 className="w-4 h-4 mr-2" />
              Share
            </Button>
          )}
          
          {/* Copy to Clipboard */}
          <Button
            onClick={handleCopy}
            variant="outline"
            className="w-full border-zinc-700 hover:bg-zinc-800 text-white font-medium py-3 rounded-xl"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 mr-2 text-emerald-400" />
                Copied!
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
