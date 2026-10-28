"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { MobileErrorBoundary } from "./mobile-error-boundary"

interface Props {
  children: React.ReactNode
}

export function MobileOptimizedWrapper({ children }: Props) {
  const [isMounted, setIsMounted] = useState(false)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const initializeMobile = async () => {
      try {
        const userAgent = navigator.userAgent.toLowerCase()
        const isMobile = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/.test(userAgent)
        const isFarcaster = userAgent.includes("farcaster") || userAgent.includes("warpcast")
        const isCoinbase = userAgent.includes("coinbase") || !!(window as any).ethereum?.isCoinbaseWallet

        console.log("Mobile initialization:", { isMobile, isFarcaster, isCoinbase, userAgent })

        // Add mobile-specific viewport meta tag if not present
        if (isMobile && !document.querySelector('meta[name="viewport"]')) {
          const viewport = document.createElement("meta")
          viewport.name = "viewport"
          viewport.content =
            "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"
          document.head.appendChild(viewport)
        }

        // Enhanced mobile optimization
        const optimizeMobile = () => {
          // Prevent zoom on input focus
          const viewport = document.querySelector('meta[name="viewport"]')
          if (viewport) {
            viewport.setAttribute(
              "content",
              "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
            )
          }

          // Add mobile-specific styles
          const style = document.createElement("style")
          style.textContent = `
            /* COMPLETELY FIXED: SVG sizing issues - override all invalid attributes */
            svg[width="small"], svg[width="medium"], svg[width="large"],
            svg[height="small"], svg[height="medium"], svg[height="large"] {
              width: 20px !important;
              height: 20px !important;
            }

            /* Fix any SVGs with string dimensions */
            svg {
              width: auto !important;
              height: auto !important;
              max-width: 24px !important;
              max-height: 24px !important;
            }

            /* Remove any invalid width/height attributes */
            svg[width*="px"]:not([width^="0"]):not([width^="1"]):not([width^="2"]):not([width^="3"]):not([width^="4"]):not([width^="5"]):not([width^="6"]):not([width^="7"]):not([width^="8"]):not([width^="9"]) {
              width: 24px !important;
            }

            svg[height*="px"]:not([height^="0"]):not([height^="1"]):not([height^="2"]):not([height^="3"]):not([height^="4"]):not([height^="5"]):not([height^="6"]):not([height^="7"]):not([height^="8"]):not([height^="9"]) {
              height: 24px !important;
            }

            /* Specific icon sizes */
            .icon-small svg { width: 16px !important; height: 16px !important; }
            .icon-medium svg { width: 24px !important; height: 24px !important; }
            .icon-large svg { width: 32px !important; height: 32px !important; }

            /* Enhanced v0 branding removal */
            [data-v0-popup],
            [data-v0-badge],
            [class*="v0-popup"],
            [class*="v0-badge"],
            [class*="built-with"],
            [class*="powered-by"],
            [id*="v0-popup"],
            [id*="v0-badge"],
            iframe[src*="v0.dev"],
            iframe[src*="vercel.com/badge"] {
              display: none !important;
              visibility: hidden !important;
              opacity: 0 !important;
              pointer-events: none !important;
              position: absolute !important;
              left: -9999px !important;
              width: 0 !important;
              height: 0 !important;
              z-index: -9999 !important;
            }

            /* Hide any tooltip/popup containing v0 or "Built with" text */
            [role="tooltip"],
            [role="dialog"],
            [data-radix-popper-content-wrapper] {
              &:has(*[class*="v0"]),
              &:has(*[class*="built-with"]),
              &:has(*[class*="powered-by"]) {
                display: none !important;
              }
            }

            /* Mobile optimizations */
            * {
              -webkit-tap-highlight-color: transparent;
              -webkit-touch-callout: none;
              -webkit-user-select: none;
              -moz-user-select: none;
              -ms-user-select: none;
              user-select: none;
            }

            input, textarea, button {
              -webkit-user-select: text;
              -moz-user-select: text;
              -ms-user-select: text;
              user-select: text;
            }

            /* Prevent overscroll bounce */
            body {
              overscroll-behavior: none;
              -webkit-overflow-scrolling: touch;
            }

            /* Optimize button interactions */
            button, [role="button"] {
              touch-action: manipulation;
              -webkit-tap-highlight-color: rgba(0, 0, 0, 0.1);
            }

            /* Improve text rendering */
            body {
              -webkit-font-smoothing: antialiased;
              -moz-osx-font-smoothing: grayscale;
              text-rendering: optimizeLegibility;
            }

            /* Safe area handling */
            .safe-area-top {
              padding-top: env(safe-area-inset-top);
            }

            .safe-area-bottom {
              padding-bottom: env(safe-area-inset-bottom);
            }

            .safe-area-left {
              padding-left: env(safe-area-inset-left);
            }

            .safe-area-right {
              padding-right: env(safe-area-inset-right);
            }

            /* Coinbase Wallet specific optimizations */
            .coinbase-wallet {
              min-height: 100vh;
              min-height: 100dvh;
            }

            .coinbase-wallet-modal {
              z-index: 9999 !important;
            }

            /* Farcaster frame optimizations */
            .farcaster-frame {
              max-height: 100vh;
              overflow-y: auto;
              max-width: 100vw;
              overflow-x: hidden;
            }

            /* Loading states */
            .loading-shimmer {
              background: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%);
              background-size: 200% 100%;
              animation: shimmer 1.5s infinite;
            }

            @keyframes shimmer {
              0% { background-position: -200% 0; }
              100% { background-position: 200% 0; }
            }

            /* Dark mode optimizations */
            @media (prefers-color-scheme: dark) {
              .loading-shimmer {
                background: linear-gradient(90deg, #2a2a2a 25%, #3a3a3a 50%, #2a2a2a 75%);
                background-size: 200% 100%;
              }
            }

            /* High contrast mode */
            @media (prefers-contrast: high) {
              button {
                border: 2px solid currentColor;
              }
            }

            /* Reduced motion */
            @media (prefers-reduced-motion: reduce) {
              *, *::before, *::after {
                animation-duration: 0.01ms !important;
                animation-iteration-count: 1 !important;
                transition-duration: 0.01ms !important;
              }
            }

            /* Clickable links styling */
            .basescan-link {
              color: #1652F0 !important;
              text-decoration: underline !important;
              cursor: pointer !important;
            }

            .basescan-link:hover {
              color: #0A3D8A !important;
              text-decoration: none !important;
            }
          `
          document.head.appendChild(style)

          // Add mobile detection classes
          document.body.classList.add(
            isMobile ? "mobile-device" : "desktop-device",
            isCoinbase ? "coinbase-wallet" : "other-wallet",
            isFarcaster ? "farcaster-frame" : "standalone-app",
          )

          // Enhanced safe area handling
          const updateSafeArea = () => {
            const safeAreaTop = getComputedStyle(document.documentElement).getPropertyValue("--sat") || "0px"
            const safeAreaBottom = getComputedStyle(document.documentElement).getPropertyValue("--sab") || "0px"

            document.documentElement.style.setProperty("--safe-area-top", safeAreaTop)
            document.documentElement.style.setProperty("--safe-area-bottom", safeAreaBottom)
          }

          updateSafeArea()
          window.addEventListener("resize", updateSafeArea)
          window.addEventListener("orientationchange", updateSafeArea)

          // Remove any existing v0 popups
          const removeV0Popups = () => {
            const selectors = [
              "[data-v0-popup]",
              "[data-v0-badge]",
              '[class*="v0-popup"]',
              '[class*="v0-badge"]',
              '[class*="built-with"]',
              '[class*="powered-by"]',
              '[id*="v0-popup"]',
              '[id*="v0-badge"]',
              '[role="tooltip"]',
              '[role="dialog"]',
              'iframe[src*="v0.dev"]',
              'iframe[src*="vercel.com/badge"]',
            ]

            selectors.forEach((selector) => {
              const elements = document.querySelectorAll(selector)
              elements.forEach((element) => {
                // Check if element contains v0 or "Built with" text
                const text = element.textContent?.toLowerCase() || ""
                if (
                  text.includes("v0") ||
                  text.includes("built with") ||
                  text.includes("powered by") ||
                  selector.includes("v0") ||
                  selector.includes("badge")
                ) {
                  element.remove()
                }
              })
            })
          }

          // Remove popups immediately and on interval
          removeV0Popups()
          const popupRemovalInterval = setInterval(removeV0Popups, 500)

          return () => {
            window.removeEventListener("resize", updateSafeArea)
            window.removeEventListener("orientationchange", updateSafeArea)
            clearInterval(popupRemovalInterval)
          }
        }

        const cleanup = optimizeMobile()

        // Reduced delay - don't wait too long for any environment
        const delay = isFarcaster ? 1000 : isCoinbase ? 800 : 300
        await new Promise((resolve) => setTimeout(resolve, delay))

        setIsMounted(true)
        setIsLoading(false)
      } catch (error) {
        console.error("Mobile initialization error:", error)
        // Always set mounted to true to prevent infinite loading
        setIsMounted(true)
        setIsLoading(false)
      }
    }

    initializeMobile()

    // Handle orientation changes
    const handleOrientationChange = () => {
      // Force a reflow to handle viewport changes
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"))
      }, 100)
    }

    window.addEventListener("orientationchange", handleOrientationChange)
    return () => window.removeEventListener("orientationchange", handleOrientationChange)
  }, [])

  // Shorter timeout to prevent hanging
  useEffect(() => {
    const fallbackTimer = setTimeout(() => {
      if (isLoading) {
        console.warn("Mobile initialization timeout, forcing mount")
        setIsMounted(true)
        setIsLoading(false)
      }
    }, 3000) // 3 second max wait

    return () => clearTimeout(fallbackTimer)
  }, [isLoading])

  if (isLoading || !isMounted) {
    return (
      <div className="min-h-screen bg-black flex justify-center items-center">
        <div className="loading-shimmer w-full max-w-md h-96 rounded-lg"></div>
      </div>
    )
  }

  return (
    <MobileErrorBoundary>
      <div className="mobile-safe mobile-optimized-wrapper">{children}</div>
    </MobileErrorBoundary>
  )
}
