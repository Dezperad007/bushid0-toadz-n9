"use client"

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

  const displayedName = displayName || username || fallbackName
  const displayedUsername = username ? `@${username}` : fid ? `FID ${fid}` : address ? "Wallet User" : "Guest"

  return (
    <div className="flex items-center space-x-3">
      <div className={`${sizeClasses[size]} rounded-full overflow-hidden bg-gray-700 flex-shrink-0`}>
        {pfpUrl ? (
          <img
            src={pfpUrl || "/placeholder.svg"}
            alt={displayedName}
            className="w-full h-full object-cover"
            loading="lazy"
            decoding="async"
            onError={(e) => {
              const target = e.target as HTMLImageElement
              target.style.display = "none"
              if (target.parentElement) {
                target.parentElement.innerHTML = `<div class="w-full h-full flex items-center justify-center text-gray-400 bg-gray-800">🐸</div>`
              }
            }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-gray-400 bg-gray-800">🐸</div>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-white truncate">{displayedName}</div>
        <div className="text-sm text-gray-400 truncate">{displayedUsername}</div>
      </div>
    </div>
  )
}
