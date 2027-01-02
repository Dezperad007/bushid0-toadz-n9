"use client"
import { useCallback, type SyntheticEvent } from "react"
import Image from "next/image"

import { Avatar, Name } from "@coinbase/onchainkit/identity"
import { base } from "viem/chains"

interface UserIdentityProps {
  address?: string
  fid?: number
  username?: string
  displayName?: string
  pfpUrl?: string
  size?: "sm" | "md" | "lg"
}

export function UserIdentity({ address, fid, username, displayName, pfpUrl, size = "md" }: UserIdentityProps) {
  // next/image resets the image source whenever its onError handler changes.
  // Keep it stable so the Cycle countdown doesn't reload avatars every second.
  const handleImageError = useCallback((e: SyntheticEvent<HTMLImageElement>) => {
    const target = e.target as HTMLImageElement
    target.style.display = "none"
    if (target.parentElement) {
      target.parentElement.innerHTML = `<div class="w-full h-full flex items-center justify-center bg-[#0b2d57] text-[#e0b23a]/80" aria-hidden="true">🌀</div>`
    }
  }, [])

  const sizeClasses = {
    sm: "w-8 h-8 text-xs",
    md: "w-12 h-12 text-sm",
    lg: "w-16 h-16 text-base",
  }

  // Create a unique identifier for display
  const hasValidProfile = pfpUrl || displayName || username
  const fallbackName = address
    ? `${address.slice(0, 6)}...${address.slice(-4)}`
    : fid
      ? `Toad ${fid}`
      : "Anonymous Toad"

  // Farcaster shows "!<fid>" for accounts without a username, and older rows hold a
  // generated "user<fid>" placeholder: neither is a handle anyone can look up.
  const handle = username?.replace(/^@/, "")
  const realHandle = handle && !handle.startsWith("!") && !/^user(\d+|wallet)$/i.test(handle) ? handle : undefined
  const displayedName = displayName || realHandle || fallbackName
  const displayedUsername = realHandle ? `@${realHandle}` : fid ? `FID ${fid}` : address ? "Wallet User" : "Guest"

  return (
    <div className="flex items-center space-x-3">
      <div className={`${sizeClasses[size]} rounded-full overflow-hidden bg-[#0b2d57] ring-1 ring-[#e0b23a]/25 flex-shrink-0`}>
        {pfpUrl ? (
          <Image
            src={pfpUrl || "/placeholder.svg"}
            alt=""
            width={64}
            height={64}
            unoptimized
            className="w-full h-full object-cover"
            onError={handleImageError}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-[#0b2d57] text-[#e0b23a]/80" aria-hidden="true">🌀</div>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-white truncate">{displayedName}</div>
        <div className="text-sm text-gray-400 truncate">{displayedUsername}</div>
      </div>
    </div>
  )
}
