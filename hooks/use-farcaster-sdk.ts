"use client"

import { useState, useEffect, useCallback } from "react"

interface SDKState {
  sdk: any
  isReady: boolean
  isLoading: boolean
  error: string | null
  capabilities: string[]
  isFarcasterEnvironment: boolean
  isCoinbaseEnvironment: boolean
  isStandaloneEnvironment: boolean
  // True for ANY Mini App host (Warpcast/Farcaster AND Base App). Wallet
  // transactions in these hosts MUST go through the real SDK provider.
  isMiniAppEnvironment: boolean
  // True specifically when running inside the Base App Mini App host.
  isBaseApp: boolean
}

export function useFarcasterSdk() {
  const [sdkState, setSDKState] = useState<SDKState>({
    sdk: null,
    isReady: false,
    isLoading: true,
    error: null,
    capabilities: [],
    isFarcasterEnvironment: false,
    isCoinbaseEnvironment: false,
    isStandaloneEnvironment: false,
    isMiniAppEnvironment: false,
    isBaseApp: false,
  })

  const detectEnvironment = useCallback(() => {
    if (typeof window === "undefined") return { isFarcaster: false, isCoinbase: false, isStandalone: true }

    const userAgent = navigator.userAgent.toLowerCase()
    const referrer = document.referrer.toLowerCase()
    const isInFrame = window.parent !== window

    // Enhanced Farcaster detection
    const isFarcaster =
      userAgent.includes("farcaster") ||
      userAgent.includes("warpcast") ||
      referrer.includes("farcaster") ||
      referrer.includes("warpcast") ||
      (isInFrame && (window.location.href.includes("farcaster") || window.location.href.includes("warpcast")))

    // Enhanced Coinbase detection
    const isCoinbase =
      userAgent.includes("coinbase") || !!window.ethereum?.isCoinbaseWallet || referrer.includes("coinbase")

    const isStandalone = !isFarcaster && !isCoinbase

    console.log("Environment detection:", {
      userAgent,
      referrer,
      isInFrame,
      isFarcaster,
      isCoinbase,
      isStandalone,
      hasEthereum: !!window.ethereum,
      parentWindow: window.parent !== window,
    })

    return { isFarcaster, isCoinbase, isStandalone }
  }, [])

  const initializeSDK = useCallback(async () => {
    try {
      console.log("Initializing SDK...")
      const { isFarcaster, isCoinbase, isStandalone } = detectEnvironment()

      setSDKState((prev) => ({
        ...prev,
        isFarcasterEnvironment: isFarcaster,
        isCoinbaseEnvironment: isCoinbase,
        isStandaloneEnvironment: isStandalone,
      }))

      // ─── Mini App detection (Farcaster AND Base App) ───────────────────────
      // Base App is a FORK of the Farcaster Mini App platform: it ships the SAME
      // @farcaster/miniapp-sdk, the same `isInMiniApp()`, and the same wallet
      // provider. So we do NOT try to guess the host from the user agent first —
      // on native Base App the app runs in a webview (not an iframe) and the UA
      // usually omits "base", which previously caused us to skip detection and
      // fall back to a MOCK sdk returning window.ethereum (transactions then
      // never surfaced inside Base App). Instead we ALWAYS load the real SDK and
      // trust its own `isInMiniApp()`, which reliably returns true in BOTH
      // Warpcast/Farcaster and the Base App by detecting the host channel.
      const ua = typeof navigator !== "undefined" ? navigator.userAgent.toLowerCase() : ""

      // Skip Mini App detection entirely when we are STRUCTURALLY incapable of
      // being in a Mini App host, so a plain browser tab doesn't pay for the SDK
      // import + host handshake before rendering.
      //
      // This is deliberately the SAME condition the SDK itself uses internally
      // (see isInMiniApp in @farcaster/miniapp-sdk/src/sdk.ts: `if
      // (!window.ReactNativeWebView && window === window.parent) return false`),
      // so it cannot disagree with the SDK. That matters because an EARLIER
      // user-agent-based shortcut here DID break the Base App -- native Base App
      // runs in a webview and its UA omits "base". A webview sets
      // ReactNativeWebView and Farcaster web runs in an iframe, so both real
      // hosts still fall through to full detection below.
      const cannotBeMiniApp = !(window as any).ReactNativeWebView && window === window.parent

      if (!cannotBeMiniApp) {
        try {
          const sdkModule = await Promise.race([
            import("@farcaster/miniapp-sdk").catch(() => import("@farcaster/frame-sdk")),
            new Promise((_, reject) => setTimeout(() => reject(new Error("SDK import timeout")), 8000)),
          ])
          const realSdk = (sdkModule as any).sdk || (sdkModule as any).default

          let isMiniApp = false
          if (realSdk && typeof realSdk.isInMiniApp === "function") {
            // NOTE: isInMiniApp(timeoutMs = 1000) applies its OWN 1s timeout, so it
            // always settles well before the 3s guard below -- the guard is just a
            // belt-and-braces net if a future SDK version changes that default.
            // Do NOT lower this below the SDK's default: misjudging a real host
            // would send Farcaster users down the non-Mini-App path and break
            // claims, which costs far more than saving a few hundred ms here.
            isMiniApp = await Promise.race([
              realSdk.isInMiniApp(),
              new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000)),
            ])
          }

          if (isMiniApp && realSdk) {
            // Determine whether the host is the Base App (for correct labeling).
            let isBaseApp = false
            try {
              const ctx = await Promise.race([
                Promise.resolve(realSdk.context),
                new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
              ])
              const clientFid = (ctx as any)?.client?.clientFid
              // Base App's Mini App client fid is 309857; Warpcast is 9152.
              isBaseApp = clientFid === 309857 || (!isFarcaster && (ua.includes("base") || isCoinbase))
            } catch {
              isBaseApp = !isFarcaster && (ua.includes("base") || isCoinbase)
            }

            // Signal ready (with retries) so the host dismisses the splash screen.
            for (let attempt = 1; attempt <= 3; attempt++) {
              try {
                await Promise.race([
                  realSdk.actions.ready({ disableNativeGestures: false }),
                  new Promise((_, reject) => setTimeout(() => reject(new Error("ready timeout")), 10000)),
                ])
                break
              } catch (e) {
                if (attempt < 3) await new Promise((r) => setTimeout(r, 2000))
              }
            }

            let capabilities: string[] = []
            try {
              capabilities = await Promise.race([
                realSdk.getCapabilities(),
                new Promise<string[]>((_, reject) => setTimeout(() => reject(new Error("cap timeout")), 3000)),
              ])
            } catch {
              capabilities = [
                "wallet.getEthereumProvider",
                "wallet.getEvmProvider",
                "actions.composeCast",
                "actions.ready",
                "actions.openUrl",
                "actions.close",
              ]
            }

            setSDKState({
              sdk: realSdk,
              isReady: true,
              isLoading: false,
              error: null,
              capabilities,
              // Keep isFarcasterEnvironment true so all existing SDK-gated paths
              // (wallet provider, composeCast, add-app) work in the Base App too.
              isFarcasterEnvironment: true,
              isCoinbaseEnvironment: false,
              isStandaloneEnvironment: false,
              isMiniAppEnvironment: true,
              isBaseApp,
            })

            console.log(`Mini App SDK ready (${isBaseApp ? "Base App" : "Farcaster"})`)
            return
          }
        } catch (error) {
          console.warn("Mini App SDK detection failed, falling back to heuristics:", error)
        }
      }
      // ───────────────────────────────────────────────────────────────────────

      // For standalone mode, provide mock capabilities
      if (isStandalone) {
        console.log("Standalone mode detected - providing mock capabilities")
        setSDKState((prev) => ({
          ...prev,
          isReady: true,
          isLoading: false,
          capabilities: ["wallet.connect", "wallet.switchNetwork", "share.url", "clipboard.writeText", "storage.local"],
          sdk: {
            // Mock SDK for standalone mode
            context: { user: null },
            actions: {
              openUrl: (url: string) => {
                // For internal navigation, use router
                if (url.startsWith("/")) {
                  window.location.href = url
                } else {
                  // For external links, try to open in same context
                  window.location.href = url
                }
              },
              share: async (data: any) => {
                if (navigator.share) {
                  return await navigator.share(data)
                } else {
                  await navigator.clipboard.writeText(data.url || data.text)
                  return { success: true }
                }
              },
            },
            wallet: {
              getEvmProvider: async () => {
                throw new Error("Wallet access not available in standalone mode")
              },
              getEthereumProvider: async () => {
                throw new Error("Wallet access not available in standalone mode")
              },
            },
          },
        }))
        return
      }

      // For Farcaster environment, use the current frame SDK
      if (isFarcaster) {
        try {
          console.log("Loading Farcaster MiniApp SDK...")
          const sdkModule = await Promise.race([
            import("@farcaster/miniapp-sdk").catch(() => import("@farcaster/frame-sdk")),
            new Promise((_, reject) => setTimeout(() => reject(new Error("SDK import timeout")), 8000)),
          ])

          const sdk = (sdkModule as any).sdk || (sdkModule as any).default

          if (!sdk) {
            throw new Error("SDK not found in module")
          }

          console.log("SDK imported, calling ready...")

          // SDK ready with retry logic
          let readySuccess = false
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              await Promise.race([
                sdk.actions.ready({
                  disableNativeGestures: false,
                }),
                new Promise((_, reject) =>
                  setTimeout(() => reject(new Error(`Ready timeout attempt ${attempt}`)), 10000),
                ),
              ])
              readySuccess = true
              console.log(`SDK ready success on attempt ${attempt}`)
              break
            } catch (error) {
              console.log(`SDK ready attempt ${attempt} failed:`, error)
              if (attempt < 3) {
                await new Promise((resolve) => setTimeout(resolve, 2000))
              }
            }
          }

          // Get capabilities with fallback
          let capabilities: string[] = []
          try {
            capabilities = await Promise.race([
              sdk.getCapabilities(),
              new Promise<string[]>((_, reject) => setTimeout(() => reject(new Error("Capabilities timeout")), 3000)),
            ])
          } catch (error) {
            console.warn("Failed to get capabilities, using defaults:", error)
            capabilities = [
              "wallet.getEthereumProvider",
              "wallet.getEvmProvider",
              "actions.composeCast",
              "actions.ready",
              "actions.openUrl",
              "actions.close",
            ]
          }

          console.log("SDK capabilities:", capabilities)

          setSDKState({
            sdk,
            isReady: true,
            isLoading: false,
            error: null,
            capabilities,
            isFarcasterEnvironment: true,
            isCoinbaseEnvironment: false,
            isStandaloneEnvironment: false,
            isMiniAppEnvironment: true,
            isBaseApp: false,
          })

          console.log("Farcaster SDK initialization complete")
        } catch (error) {
          console.error("Farcaster SDK initialization failed:", error)

          // Fallback to limited mode for Farcaster
          setSDKState({
            sdk: null,
            isReady: true,
            isLoading: false,
            error: `SDK Error: ${error instanceof Error ? error.message : "Unknown error"}`,
            capabilities: ["basic"], // Limited capabilities
            isFarcasterEnvironment: true,
            isCoinbaseEnvironment: false,
            isStandaloneEnvironment: false,
            isMiniAppEnvironment: true,
            isBaseApp: false,
          })
        }
      } else if (isCoinbase) {
        // For Coinbase environment, provide basic capabilities
        console.log("Coinbase environment detected")
        setSDKState((prev) => ({
          ...prev,
          isReady: true,
          isLoading: false,
          capabilities: ["wallet.connect", "wallet.switchNetwork", "share.url"],
          sdk: {
            context: { user: null },
            actions: {
              openUrl: (url: string) => {
                if (url.startsWith("/")) {
                  window.location.href = url
                } else {
                  window.location.href = url
                }
              },
            },
            wallet: {
              getEvmProvider: async () => {
                if (window.ethereum) {
                  return window.ethereum
                }
                throw new Error("No ethereum provider")
              },
              getEthereumProvider: async () => {
                if (window.ethereum) {
                  return window.ethereum
                }
                throw new Error("No ethereum provider")
              },
            },
          },
        }))
      }
    } catch (error) {
      console.error("SDK initialization failed:", error)
      const errorMessage = error instanceof Error ? error.message : "SDK initialization failed"

      setSDKState({
        sdk: null,
        isReady: true, // Set to true to prevent infinite loading
        isLoading: false,
        error: errorMessage,
        // Provide fallback capabilities even on error
        capabilities: ["basic", "wallet.connect"],
        isFarcasterEnvironment: false,
        isCoinbaseEnvironment: false,
        isStandaloneEnvironment: true,
        isMiniAppEnvironment: false,
        isBaseApp: false,
      })
    }
  }, [detectEnvironment])

  useEffect(() => {
    // Start immediately. The whole page is gated behind `isLoading`, so any delay
    // here is spinner time for EVERY host. This used to wait 500ms "to prevent
    // splash screen hanging", but hanging is already prevented by the timeouts
    // around each SDK call below -- the delay only ever added latency.
    initializeSDK()
  }, [initializeSDK])

  return sdkState
}

export { useFarcasterSdk as useFarcasterSDK }
