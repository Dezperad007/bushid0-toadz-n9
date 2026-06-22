"use client"

import type React from "react"
import type { SafeAreaInsets } from "@/types/farcaster"

interface SafeAreaWrapperProps {
  children: React.ReactNode
  safeAreaInsets?: SafeAreaInsets | null
  className?: string
}

export function SafeAreaWrapper({ children, safeAreaInsets, className = "" }: SafeAreaWrapperProps) {
  // Only apply safe area insets if they exist and are valid
  const style =
    safeAreaInsets && typeof safeAreaInsets === "object"
      ? {
          paddingTop: Math.max(0, safeAreaInsets.top || 0),
          paddingBottom: Math.max(0, safeAreaInsets.bottom || 0),
          paddingLeft: Math.max(0, safeAreaInsets.left || 0),
          paddingRight: Math.max(0, safeAreaInsets.right || 0),
        }
      : {}

  return (
    <div style={style} className={className} suppressHydrationWarning>
      {children}
    </div>
  )
}
