"use client"

import type React from "react"
import type { SafeAreaInsets } from "@/types/farcaster"

interface SafeAreaWrapperProps {
  children: React.ReactNode
  safeAreaInsets?: SafeAreaInsets | null
  className?: string
}

export function SafeAreaWrapper({ children, safeAreaInsets, className = "" }: SafeAreaWrapperProps) {
  const top = Math.max(0, safeAreaInsets?.top || 0)
  const bottom = Math.max(0, safeAreaInsets?.bottom || 0)
  const left = Math.max(0, safeAreaInsets?.left || 0)
  const right = Math.max(0, safeAreaInsets?.right || 0)
  // Always honor CSS env() so installed PWAs, iPhone Safari, and mini apps keep
  // content clear of notches even when the host does not pass SDK insets.
  // Bottom inset stays with .agent-clearance so we do not double-pad the footer.
  const style = {
    paddingTop: top ? `max(${top}px, env(safe-area-inset-top))` : "env(safe-area-inset-top)",
    paddingBottom: bottom ? `${bottom}px` : undefined,
    paddingLeft: left ? `max(${left}px, env(safe-area-inset-left))` : "env(safe-area-inset-left)",
    paddingRight: right ? `max(${right}px, env(safe-area-inset-right))` : "env(safe-area-inset-right)",
  }

  return (
    <div style={style} className={className} suppressHydrationWarning>
      {children}
    </div>
  )
}
