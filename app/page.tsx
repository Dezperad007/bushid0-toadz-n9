"use client"
import { profileFetch } from "@/lib/profile-auth"

import { targetUsdForPoints } from "@/lib/claim-payout"
import { useState, useEffect, useCallback, useRef } from "react"
import { Button } from "@/components/ui/button"
import { TobyWorldWordmark } from "@/components/tobyworld-wordmark"
import { FanNote } from "@/components/fan-note"
import { SafeAreaWrapper } from "@/components/safe-area-wrapper"
import { MobileOptimizedWrapper } from "@/components/mobile-optimized-wrapper"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { useQuickAuth } from "@/hooks/use-quick-auth"
import { useWallet, AccountChoiceRequired } from "@/hooks/use-wallet"
import { WalletPicker } from "@/components/wallet/wallet-picker"
import { WalletCorner } from "@/components/wallet/wallet-corner"
import { OpenInAppChip } from "@/components/open-in-app-chip"
import { CommunityHomeChip } from "@/components/community-home-chip"
import { readActiveWallet, type WalletOption } from "@/lib/wallet-providers"
import { getSigningProvider, ensureBaseChain } from "@/lib/wallet-tx"
import { authFetch, authFetchDetailed, walletFetch, clearWalletSessionToken } from "@/lib/auth-fetch"
import { ensureWalletSession, hasWalletSession } from "@/lib/siwe-message"
import { useOptionalPrivyBridge } from "@/components/privy/use-privy-bridge"
import { PrivyEntry } from "@/components/privy/privy-entry"
import { useWagmiClaim } from "@/hooks/use-wagmi-claim"
import { useServerTokenBalance } from "@/hooks/use-server-token-balance"
import { useCoinbaseBalances } from "@/hooks/use-coinbase-balances"
import { useCoinbaseMarketData } from "@/hooks/use-coinbase-market-data"
import { baseAppProfileService } from "@/lib/base-app-profile"
import { XHandleLink } from "@/components/x-handle-link"
import { getTimeUntilSundayReset } from "@/lib/weekly-reset"
import { ethers } from "ethers" // Import ethers
import { NotificationShareModal } from "@/components/notification-share-modal"
import { captureNotifShareIntent, clearNotifShareIntent, peekNotifShareIntent } from "@/lib/notif-share-intent"
import { TokenClaimReveal } from "@/components/token-claim-reveal"
import { NotifyReminderCard } from "@/components/notify-reminder-card"
import { getTokenVisual, formatTokenAmount, formatUsd } from "@/lib/token-visuals"
import {
  ADD_SESSION_KEY,
  ADD_SNOOZE_KEY,
  ADD_SNOOZE_MS,
  APP_ADDED_KEY,
  REMINDER_BANNER_KEY,
  REMINDER_BANNER_MS,
  canRequestAddMiniApp,
  canShowNotificationReminder,
  createMiniAppEvidence,
  noteVisit,
  isSnoozed,
  readMiniAppContext,
  readStorage,
  reduceMiniAppEvidence,
  removeStorage,
  resolveMiniAppState,
  supportsAddMiniApp,
  writeStorage,
} from "@/lib/miniapp-add-state"

interface HolderCounts {
  tobyHolders: string | number
  taboshiHolders: string | number
  patienceHolders: string | number
  tobyMarketCap: string | number
  taboshiMarketCap: string | number
  patienceMarketCap: string | number
  tobyChange24h?: number
  taboshiChange24h?: number
  patienceChange24h?: number
  tobyChange7d?: number
  taboshiChange7d?: number
  patienceChange7d?: number
  tobyChange30d?: number
  taboshiChange30d?: number
  patienceChange30d?: number
  tobyHoldersAccurate?: boolean
  taboshiHoldersAccurate?: boolean
  patienceHoldersAccurate?: boolean
  tobyHoldersChange24h?: number
  taboshiHoldersChange24h?: number
  patienceHoldersChange24h?: number
  tobyHoldersChange7d?: number
  taboshiHoldersChange7d?: number
  patienceHoldersChange7d?: number
  tobyHoldersChange30d?: number
  taboshiHoldersChange30d?: number
  patienceHoldersChange30d?: number
  source?: string
  accuracy?: "high" | "medium" | "estimated"
  lastRefresh?: string
}

interface ClaimHistoryItem {
  timestamp: string
  tokenType: string
  tokenAmount: number
  pointsUsed: number
  transactionHash: string
  live: boolean
  tokenInfo: {
    symbol: string
    name: string
    emoji: string
  }
}

// Format holder counts with abbreviations. Null (source unavailable) renders as a dash.
function formatHolderCount(count: number | null | undefined): string {
  if (count === null || count === undefined || !Number.isFinite(count)) return "—"
  if (count >= 1000000) {
    return `${(count / 1000000).toFixed(2)}M`
  } else if (count >= 1000) {
    return `${(count / 1000).toFixed(1)}K`
  }
  return count.toLocaleString()
}

// Format market cap. Null (source unavailable) renders as a dash.
function formatMarketCap(marketCap: number | null | undefined): string {
  if (marketCap === null || marketCap === undefined || !Number.isFinite(marketCap)) return "—"
  if (marketCap >= 1000000000) {
    return `$${(marketCap / 1000000000).toFixed(2)}B`
  } else if (marketCap >= 1000000) {
    return `$${(marketCap / 1000000).toFixed(2)}M`
  } else if (marketCap >= 1000) {
    return `$${(marketCap / 1000).toFixed(1)}K`
  }
  return `$${marketCap.toLocaleString()}`
}

// Stats shown when live market data can't be reached. Dashes, never estimates.
// Holder counts + holder-change figures are hidden in the UI while no reliable free
// holder source is available. The data path is untouched; flip to true to bring them back.
const SHOW_HOLDER_COUNTS = false

const UNAVAILABLE_HOLDER_COUNTS: HolderCounts = {
  tobyHolders: "—",
  taboshiHolders: "—",
  patienceHolders: "—",
  tobyMarketCap: "—",
  taboshiMarketCap: "—",
  patienceMarketCap: "—",
  source: "unavailable",
  accuracy: "estimated",
}

// Format a 24h percentage change with a 🌱 (green) or 🔻 (red) indicator.
// Returns null when the value isn't a usable number so we render nothing.
function formatChange24h(change?: number): { text: string; positive: boolean } | null {
  if (change === undefined || change === null || !Number.isFinite(change)) return null
  const positive = change >= 0
  const emoji = positive ? "🌱" : "🔻"
  return { text: `${emoji} ${positive ? "+" : ""}${change.toFixed(2)}%`, positive }
}

// Format the weekly holder gain/loss as a signed count (e.g. "+42" / "-7").
// Returns null when we don't yet have a ~1-week-old snapshot to compare against.
function formatHolderChange(change?: number): { text: string; positive: boolean } | null {
  if (change === undefined || change === null || !Number.isFinite(change)) return null
  const positive = change >= 0
  return { text: `${positive ? "+" : ""}${change.toLocaleString()}`, positive }
}

// Helper function to format balance display
function formatBalance(balance: string, symbol: string): string {
  const num = Number(balance)
  if (num === 0) return `0 ${symbol}`
  if (num >= 1000000000) return `${(num / 1000000000).toFixed(2)}B ${symbol}`
  if (num >= 1000000) return `${(num / 1000000).toFixed(2)}M ${symbol}`
  if (num >= 1000) return `${(num / 1000).toFixed(2)}K ${symbol}`
  if (num >= 1) return `${num.toFixed(2)} ${symbol}`
  return `${num.toFixed(6)} ${symbol}`
}

// Helper function to format time until next claim
function formatTimeUntilClaim(nextClaimTime: string): string {
  const now = new Date()
  const next = new Date(nextClaimTime)
  const diff = next.getTime() - now.getTime()

  if (diff <= 0) return "Available now"

  const hours = Math.floor(diff / (1000 * 60 * 60))
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))

  if (hours > 0) {
    return `${hours}h ${minutes}m`
  } else {
    return `${minutes}m`
  }
}

function handleExternalLink(url: string) {
  try {

    // For Telegram links - special handling
    if (url.includes("telegram") || url.includes("t.me")) {
      const telegramUrl = "https://t.me/toadgang"

      if (typeof window !== "undefined") {
        window.open(telegramUrl, "_blank", "noopener,noreferrer")
      }
      return
    }

    // For all other external links - open in new tab
    if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer")
    }
  } catch (error) {
    console.error("Failed to open link:", error)
    // Fallback - try direct navigation
    if (typeof window !== "undefined") {
      window.location.href = url
    }
  }
}

export default function BushidoToadzHome() {
  const [holderCounts, setHolderCounts] = useState<HolderCounts>({
    tobyHolders: "[Loading...]",
    taboshiHolders: "[Loading...]",
    patienceHolders: "[Loading...]",
    tobyMarketCap: "[Loading...]",
    taboshiMarketCap: "[Loading...]",
    patienceMarketCap: "[Loading...]",
  })
  const [status, setStatus] = useState("Loading live market data...")
  // Timeframe that the header stats cycle through: 24h → 7d → 30d → repeat.
  const [statsTimeframe, setStatsTimeframe] = useState<"24h" | "7d" | "30d">("24h")
  const [isClaimingLoot, setIsClaimingLoot] = useState(false)
  const [showConfirmClaim, setShowConfirmClaim] = useState(false)
  const [userPoints, setUserPoints] = useState<any>(null)
  const [pointsRevealed, setPointsRevealed] = useState(false)
  const [tokenValue, setTokenValue] = useState<any>(null)
  const [isMobileEnvironment, setIsMobileEnvironment] = useState(() => {
    if (typeof window !== "undefined") {
      const ua = navigator.userAgent.toLowerCase()
      const isMobileUA = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/.test(ua)
      const isSmallScreen = window.innerWidth <= 768
      return isMobileUA || isSmallScreen
    }
    return false
  })
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [lastRefreshTime, setLastRefreshTime] = useState<Date | null>(null)
  const [showCommunityDropdown, setShowCommunityDropdown] = useState(false)
  const [showMerchDropdown, setShowMerchDropdown] = useState(false)
  const [cooldownStatus, setCooldownStatus] = useState<any>(null)
  const [balanceSource, setBalanceSource] = useState<"basescan" | "coinbase" | null>(null)
  // Wallet dropdown removed - auto-detect wallet
  const [claimResult, setClaimResult] = useState<any>(null)
  const [isInitialLoad, setIsInitialLoad] = useState(true)
  const [lastFetchTime, setLastFetchTime] = useState(0)
  const [showClaimsHistory, setShowClaimsHistory] = useState(false)
  const [claimedLoot, setClaimedLoot] = useState<any>(null) // State for the loot modal
  const [showLootModal, setShowLootModal] = useState(false) // State to control loot modal visibility
  const [hasSharedClaim, setHasSharedClaim] = useState(false) // Track if user shared this claim
  
  // Edit profile state
  const [showEditProfile, setShowEditProfile] = useState(false)
  const [editName, setEditName] = useState("")
  const [editPfpUrl, setEditPfpUrl] = useState("")
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [profileSaveMsg, setProfileSaveMsg] = useState("")
  const [isUploadingPfp, setIsUploadingPfp] = useState(false)
  const [savedProfile, setSavedProfile] = useState<{displayName?: string; pfpUrl?: string; hasCustomProfile?: boolean} | null>(null)
  const [sharingClaim, setSharingClaim] = useState(false) // Loading state for share
  const [miniAppEvidence, setMiniAppEvidence] = useState(createMiniAppEvidence)
  const miniAppEvidenceRef = useRef(miniAppEvidence)
  const miniAppContextRef = useRef<any>(null)
  const previousMiniAppSdkRef = useRef<any>(null)
  const automaticAddPromptOpenedRef = useRef(false)
  const notificationStatusFetchedRef = useRef<string | null>(null)
  const addPromptPromiseRef = useRef<Promise<boolean> | null>(null)
  const { status: miniAppStatus, hasNotifications } = resolveMiniAppState(miniAppEvidence)
  const hasAddedApp = miniAppStatus === "added"
  const [contextFid, setContextFid] = useState<number | null>(null) // context.user.fid fallback (Base app)
  const [showReminderBanner, setShowReminderBanner] = useState(false)
  const [reminderHint, setReminderHint] = useState(false)
  const [reminderBusy, setReminderBusy] = useState(false)
  /** null until checked on mount; true for a returning visitor (see noteVisit). */
  const [returningVisit, setReturningVisit] = useState<boolean | null>(null)
  /** Dev-only design preview of the reminder card: ?previewNotify=added|new */
  const [previewNotify, setPreviewNotify] = useState<null | "added" | "new">(null)
  const pendingNotificationRef = useRef<any>(null)
  const [weeklyCountdown, setWeeklyCountdown] = useState("") // Live countdown display
  const [showNotificationShare, setShowNotificationShare] = useState(false) // Notification share modal
  const [notificationShareSeed, setNotificationShareSeed] = useState<number | null>(null)
  // const [nextClaimTime, setNextClaimTime] = useState<string | null>(null)
  const FETCH_COOLDOWN = 30000 // 30 seconds between automatic fetches

  // Use optimized hooks
  const {
    sdk,
    isReady: isSDKReady,
    isLoading: sdkLoading,
    error: sdkError,
    capabilities,
    isFarcasterEnvironment,
    isCoinbaseEnvironment,
    isMiniAppEnvironment,
    isBaseApp,
  } = useFarcasterSDK()
  const {
    user,
    isAuthenticated,
    isLoading: authLoading,
    error: authError,
    makeAuthenticatedRequest,
  } = useQuickAuth(sdk)
  const privyBridge = useOptionalPrivyBridge()
  const wallet = useWallet(sdk, isFarcasterEnvironment)
  const [showWalletPicker, setShowWalletPicker] = useState(false)
  // Base App uses the standard wagmi/viem stack for transactions (not the Farcaster SDK)
  const { sendClaimFeeViaWagmi } = useWagmiClaim()

  // Use both balance fetching methods
  const serverBalances = useServerTokenBalance()
  const coinbaseBalances = useCoinbaseBalances()

  const marketData = useCoinbaseMarketData()

  // Enhanced mobile environment detection
  useEffect(() => {
    const checkMobile = () => {
      const userAgent = navigator.userAgent.toLowerCase()
      const isMobileDevice = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/.test(userAgent)
      const isSmallScreen = window.innerWidth <= 768
      const isFarcasterMobile = userAgent.includes("farcaster") || userAgent.includes("warpcast")
      const isCoinbaseMobile = userAgent.includes("coinbase")

      setIsMobileEnvironment(isMobileDevice || isSmallScreen || isFarcasterMobile || isCoinbaseMobile)
    }

    checkMobile()
    window.addEventListener("resize", checkMobile)
    return () => window.removeEventListener("resize", checkMobile)
  }, [])

  // Check if user arrived from a notification with share param.
  // The intent is captured before the URL is cleaned, so the browser's second
  // mount (legacy tree -> Privy tree) still opens the modal with the same seed.
  useEffect(() => {
    if (typeof window === "undefined") return
    if (captureNotifShareIntent(window.location.search)) {
      // Clean up URL params without triggering navigation
      const url = new URL(window.location.href)
      url.searchParams.delete("notif")
      url.searchParams.delete("share")
      url.searchParams.delete("m")
      url.searchParams.delete("d")
      window.history.replaceState({}, "", url.toString())
    }
    const intent = peekNotifShareIntent()
    if (intent) {
      // Show the notification share modal, seeded with the day they tapped
      // `d` = UTC day number the notification was sent; the modal derives that day's riddle.
      setNotificationShareSeed(intent.seed)
      setShowNotificationShare(true)
    }
  }, [])

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Element

      // Check if the click is inside any dropdown container
      const isInsideDropdown = target.closest(".dropdown-container")

      if (!isInsideDropdown) {
        setShowCommunityDropdown(false)
        setShowMerchDropdown(false)
        setShowClaimsHistory(false)
      }
    }

    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  // Enhanced fetch holder counts with REAL LIVE market data integration
  const fetchHolderCounts = useCallback(
    async (forceRefresh = false): Promise<HolderCounts> => {
      try {
        // Prevent rapid successive calls unless forced
        const now = Date.now()
        if (!forceRefresh && now - lastFetchTime < FETCH_COOLDOWN) {
          return holderCounts
        }

        // Only log for manual refreshes to reduce console spam
        if (forceRefresh) {
        }

        setLastFetchTime(now)

        // Real data only: exact explorer holder counts + DexScreener/CoinGecko market caps.
        const liveMarketData = await marketData.refresh(forceRefresh)

        if (!liveMarketData) {
          // Keep whatever real numbers we already have rather than blanking them.
          return holderCounts.source && holderCounts.source !== "unavailable"
            ? holderCounts
            : { ...UNAVAILABLE_HOLDER_COUNTS, lastRefresh: new Date().toISOString() }
        }

        const nullToUndefined = (v: number | null | undefined) => (v === null ? undefined : v)
        const { tobyData, taboshiData, patienceData } = liveMarketData

        const formattedData: HolderCounts = {
          tobyHolders: formatHolderCount(tobyData.holders),
          taboshiHolders: formatHolderCount(taboshiData.holders),
          patienceHolders: formatHolderCount(patienceData.holders),
          tobyMarketCap: formatMarketCap(tobyData.marketCap),
          taboshiMarketCap: formatMarketCap(taboshiData.marketCap),
          patienceMarketCap: formatMarketCap(patienceData.marketCap),
          // Price % change: 24h from DexScreener, 7d/30d from CoinGecko.
          tobyChange24h: nullToUndefined(tobyData.priceChange24h),
          taboshiChange24h: nullToUndefined(taboshiData.priceChange24h),
          patienceChange24h: nullToUndefined(patienceData.priceChange24h),
          tobyChange7d: nullToUndefined(tobyData.priceChange7d),
          taboshiChange7d: nullToUndefined(taboshiData.priceChange7d),
          patienceChange7d: nullToUndefined(patienceData.priceChange7d),
          tobyChange30d: nullToUndefined(tobyData.priceChange30d),
          taboshiChange30d: nullToUndefined(taboshiData.priceChange30d),
          patienceChange30d: nullToUndefined(patienceData.priceChange30d),
          // Only exact on-chain holder counts are flagged accurate and shown.
          tobyHoldersAccurate: tobyData.holdersAccurate === true,
          taboshiHoldersAccurate: taboshiData.holdersAccurate === true,
          patienceHoldersAccurate: patienceData.holdersAccurate === true,
          // Holder gain/loss over 24h/7d/30d (undefined until enough snapshots exist).
          tobyHoldersChange24h: tobyData.holdersChange24h,
          taboshiHoldersChange24h: taboshiData.holdersChange24h,
          patienceHoldersChange24h: patienceData.holdersChange24h,
          tobyHoldersChange7d: tobyData.holdersChange7d,
          taboshiHoldersChange7d: taboshiData.holdersChange7d,
          patienceHoldersChange7d: patienceData.holdersChange7d,
          tobyHoldersChange30d: tobyData.holdersChange30d,
          taboshiHoldersChange30d: taboshiData.holdersChange30d,
          patienceHoldersChange30d: patienceData.holdersChange30d,
          source: liveMarketData.source,
          accuracy: "high",
          lastRefresh: new Date().toISOString(),
        }

        if (forceRefresh) {
        }
        return formattedData
      } catch (error) {
        if (forceRefresh) {
          console.error("Fetch holder counts error:", error)
        }
        return holderCounts.source && holderCounts.source !== "unavailable"
          ? holderCounts
          : { ...UNAVAILABLE_HOLDER_COUNTS, lastRefresh: new Date().toISOString() }
      }
    },
    [marketData, lastFetchTime, holderCounts],
  )

  // ENHANCED: Fetch user points with multi-environment support
  // overrideAddress allows callers to pass the address directly (avoids stale-closure issues)
  const fetchUserPoints = useCallback(async (overrideAddress?: string) => {
    try {
      let response: Response

      const effectiveAddress = overrideAddress || wallet.address


      if (isAuthenticated && makeAuthenticatedRequest) {
        // Farcaster authenticated user
        response = await makeAuthenticatedRequest("/api/auth/points")
      } else if (effectiveAddress) {
        // Coinbase/Base wallet user - use effectiveAddress which may come from the caller
        response = await fetch(`/api/auth/points?walletAddress=${effectiveAddress}`)
      } else {
        return null
      }

      if (response.ok) {
        const pointsData = await response.json()

        // Also fetch cooldown status
        let cooldownResponse: Response
        if (isAuthenticated && makeAuthenticatedRequest) {
          cooldownResponse = await makeAuthenticatedRequest("/api/auth/points?action=cooldown-status")
        } else if (wallet.isConnected && wallet.address) {
          cooldownResponse = await fetch(`/api/auth/points?action=cooldown-status&walletAddress=${wallet.address}`)
        } else {
          return pointsData
        }

        if (cooldownResponse.ok) {
          const cooldownData = await cooldownResponse.json()
          setCooldownStatus(cooldownData)
        }

        return pointsData
      } else {
        console.error("Failed to fetch user points:", response.status)
        const errorText = await response.text()
        console.error("Error details:", errorText)
      }
    } catch (error) {
      console.error("Failed to fetch user points:", error)
    }
    return null
  }, [isAuthenticated, makeAuthenticatedRequest, wallet.isConnected, wallet.address])

  // Friendly notice when a points award could not be recorded.
  const [pointsToast, setPointsToast] = useState<string | null>(null)
  useEffect(() => {
    if (!pointsToast) return
    const t = setTimeout(() => setPointsToast(null), 6000)
    return () => clearTimeout(t)
  }, [pointsToast])

  // Wallet-only users need a SIWE wallet session for point awards. Ask for ONE
  // signature (session reused for 7 days); never re-prompt if declined this session.
  const walletSessionDeclinedRef = useRef(false)
  const walletSessionInFlightRef = useRef<Promise<boolean> | null>(null)
  const ensureWalletSessionForPoints = useCallback(
    async (addr: string): Promise<boolean> => {
      if (await hasWalletSession(addr)) return true
      if (walletSessionDeclinedRef.current) return false
      if (walletSessionInFlightRef.current) return walletSessionInFlightRef.current
      const p = (async () => {
        try {
          const provider = await getSigningProvider(sdk)
          if (!provider) return false
          // Never let a wallet that silently ignores the request block points forever.
          await Promise.race([
            ensureWalletSession(provider as any, addr),
            new Promise((_, rej) => setTimeout(() => rej(new Error("wallet sign-in timed out")), 90_000)),
          ])
          return true
        } catch (err) {
          console.warn("[points] wallet sign-in declined or failed:", err)
          walletSessionDeclinedRef.current = true
          return false
        } finally {
          walletSessionInFlightRef.current = null
        }
      })()
      walletSessionInFlightRef.current = p
      return p
    },
    [sdk],
  )

  // ENHANCED: Add activity with multi-environment support
  const addActivity = useCallback(
    async (activityType: string, metadata: any = {}, overrideAddress?: string) => {
      try {
        let response: Response | null = null
        const effectiveAddress = overrideAddress || wallet.address
        const postWallet = () =>
          walletFetch("/api/auth/points", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ activityType, metadata, walletAddress: effectiveAddress }),
          })

        if (isAuthenticated && makeAuthenticatedRequest) {
          // Farcaster Quick Auth user (authFetch falls back to wallet session on failure)
          response = await makeAuthenticatedRequest("/api/auth/points", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ activityType, metadata }),
          })
        }

        if ((!response || response.status === 401) && effectiveAddress) {
          // Wallet user (or Quick Auth failed): make sure a wallet session exists, then send it
          const ok = await ensureWalletSessionForPoints(effectiveAddress)
          if (ok) {
            response = await postWallet()
            if (response.status === 401) {
              // stale session token: one fresh sign-in, then retry once
              clearWalletSessionToken()
              if (await ensureWalletSessionForPoints(effectiveAddress)) response = await postWallet()
            }
          } else if (!response) {
            setPointsToast("Sign in with your wallet to earn points. Your progress is safe — tap again any time.")
            return null
          }
        }

        if (!response) return null

        if (response.ok) {
          return await response.json()
        }
        const errorText = await response.text()
        console.error("Failed to add activity:", response.status, errorText)
        if (response.status === 401) {
          setPointsToast("We couldn't verify your account, so these points weren't saved. Sign in with your wallet and try again.")
        } else if (response.status >= 500) {
          setPointsToast("Points couldn't be saved right now. Please try again in a moment.")
        }
      } catch (error) {
        console.error("Failed to add activity:", error)
        setPointsToast("Points couldn't be saved right now. Please try again in a moment.")
      }
      return null
    },
    [isAuthenticated, makeAuthenticatedRequest, wallet.address, ensureWalletSessionForPoints],
  )

  // Load initial data with mobile-specific handling
  useEffect(() => {
    if (!isInitialLoad) return // Only run once during initial load

    const loadInitialData = async () => {
      try {
        setStatus("Loading live market data...")
        const counts = await fetchHolderCounts(false) // Don't force refresh on initial load
        setHolderCounts(counts)
        setLastRefreshTime(new Date())
        setIsInitialLoad(false) // Mark initial load as complete

        // Don't wait for SDK in non-Farcaster environments
        if (!isFarcasterEnvironment && !isCoinbaseEnvironment) {
          setStatus("Ready to claim, toad!")
          return
        }

        // Shorter timeout for loading states
        if (sdkLoading || authLoading) {
          setStatus("Loading authentication...")
          return
        }

        if (sdkError) {
          console.warn("SDK Error:", sdkError)
          setStatus("Ready to claim, toad!")
          return
        }

        if (authError) {
          console.warn("Auth Error:", authError)
          setStatus("Ready to claim, toad!")
          return
        }

        if (isAuthenticated && user) {
          setStatus("Loading user data...")

          const pointsData = await fetchUserPoints()
          if (pointsData) {
            setUserPoints(pointsData.points)
            setTokenValue(pointsData.tokenValue)
          }

          setStatus(`Connected as ${user.username || user.displayName || `FID ${user.fid}`}`)
        } else if (isCoinbaseEnvironment || wallet.isConnected) {
          // For Coinbase/Base App users, try fetching points if wallet is already auto-connected
          const addr = wallet.address
          if (addr) {
            setStatus("Loading user data...")
            const pointsData = await fetchUserPoints(addr)
            if (pointsData) {
              setUserPoints(pointsData.points)
              setTokenValue(pointsData.tokenValue)
            }
            setStatus("Ready to claim, toad!")
          } else {
            setStatus("Ready to claim, toad! Connect a wallet to earn points.")
          }
        } else {
          setStatus("Ready to claim, toad!")
        }
      } catch (error) {
        console.error("Initial data loading error:", error)
        setStatus("Ready to claim, toad! (Fallback mode)")
        setIsInitialLoad(false) // Mark as complete even on error
      }
    }

    // Reduced delay to prevent hanging
    const initDelay = isMobileEnvironment ? 500 : 200
    const timer = setTimeout(loadInitialData, initDelay)

    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot init; intentionally keyed on isInitialLoad only
  }, [isInitialLoad]) // Only depend on isInitialLoad

  // Fetch points from Supabase when wallet connects, and award daily_login (server enforces 24h cooldown)
  useEffect(() => {

    if (!wallet.isConnected || !wallet.address) return
    if (authLoading) return // wait for Quick Auth to settle before choosing the wallet path

    const addr = wallet.address
    // Drop the previous wallet's points immediately so a switch never flashes the wrong total.
    setUserPoints(null)
    setTokenValue(null)
    setCooldownStatus(null)

    const syncPointsFromServer = async () => {
      try {
        // Step 0: connecting (or the silent auto-reconnect on every page load) must
        // NEVER pop a signature. Reuse an existing SIWE session if there is one; a
        // wallet-only user is asked to sign only at the first real state change
        // (claim), and that session is then reused for 7 days. In Farcaster/Base
        // mini apps Quick Auth identifies the user, so no SIWE at all.
        // Quick Auth (mini apps) awards daily_login itself. Everyone else -- web
        // wallets, and mini apps where Quick Auth failed -- uses the wallet
        // session: one signature, reused for 7 days, never re-prompted if declined.
        if (!isAuthenticated) {
          const result = await addActivity(
            "daily_login",
            { source: "wallet_connect", timestamp: Date.now() },
            addr,
          )
          if (result?.success === false && result?.error) console.warn("[points] daily_login:", result.error)
        }

        // Step 2: Fetch authoritative points from Supabase
        const res = await fetch(`/api/auth/points?walletAddress=${addr}`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const pointsData = await res.json()
        if (pointsData) {
          setUserPoints(pointsData.points)
          setTokenValue(pointsData.tokenValue)
        }

        // Step 3: Fetch cooldown status
        const cooldownRes = await fetch(`/api/auth/points?action=cooldown-status&walletAddress=${addr}`)
        if (cooldownRes.ok) {
          const cooldownData = await cooldownRes.json()
          setCooldownStatus(cooldownData)
        }

        // NOTE: saved profile (custom name/pfp) is loaded by a dedicated effect
        // below so it never gets skipped when this points fetch fails.
      } catch (err) {
        console.error("[v0] points sync error:", err)
      }
    }

    syncPointsFromServer()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet.isConnected, wallet.address, authLoading])

  // DEDICATED saved-profile loader. Runs independently of points sync (so it is
  // never skipped by a points fetch error) and whenever we have EITHER a FID or a
  // wallet address. This keeps the custom name/pfp persistent across reloads and
  // in sync with the leaderboard page, which writes to the same row.
  useEffect(() => {
    const fid = user?.fid
    const addr = wallet.address
    if (!fid && !addr) {
      setSavedProfile(null)
      return
    }
    setSavedProfile(null)

    const loadSavedProfile = async () => {
      try {
        const params = new URLSearchParams()
        if (fid) params.set("fid", String(fid))
        if (addr) params.set("walletAddress", addr)
        const res = await fetch(`/api/get-profile?${params.toString()}`)
        if (!res.ok) return
        const data = await res.json()
        if (data.success && data.profile && data.profile.hasCustomProfile) {
          setSavedProfile(data.profile)
        }
      } catch (err) {
        console.error("[v0] profile load error:", err)
      }
    }

    loadSavedProfile()
  }, [user?.fid, wallet.address])

  // Cycle the header stats through 24h → 7d → 30d every few seconds so users see
  // each timeframe's price % and holder gain/loss without any interaction.
  useEffect(() => {
    const order: Array<"24h" | "7d" | "30d"> = ["24h", "7d", "30d"]
    const interval = setInterval(() => {
      setStatsTimeframe((prev) => order[(order.indexOf(prev) + 1) % order.length])
    }, 4000)
    return () => clearInterval(interval)
  }, [])

  // Enhanced haptic feedback with error handling
  const triggerHaptic = useCallback(
    async (type: "light" | "medium" | "heavy" = "medium") => {
      if (!sdk || !isSDKReady || !isMobileEnvironment) return

      try {
        if (capabilities.includes("haptics.impactOccurred")) {
          await sdk.haptics.impactOccurred(type)
        }
      } catch (error) {
        // Silently handle haptic errors - they're not critical
      }
    },
    [sdk, isSDKReady, capabilities, isMobileEnvironment],
  )

  // Connect (or switch to) a wallet, then load everything that depends on the address.
  // With no `chosen` option we let the hook pick the natural wallet for the environment;
  // the picker dialog passes a specific option so the user can choose on the web.
  // Everything that happens *after* a wallet is connected: balances, points, profile. Runs
  // in the background so the picker dialog can close the moment the connect succeeds.
  const loadConnectedWallet = useCallback(
    async (result: { address: string; chainId: number | null; walletName: string | null }) => {
      try {
        const walletName = result.walletName

        if (result.chainId !== 8453) {
          setStatus("Switching to Base network...")
          const switched = await wallet.switchToBase()
          if (switched) {
            setStatus("Connected to Base network!")
          } else {
            setStatus("Please switch to Base network manually")
            return
          }
        }

        // Try both balance sources and use whichever succeeds
        setStatus("Loading token balances...")

        // Try Coinbase balances first
        const coinbaseResult = await coinbaseBalances.fetchBalances(result.address)
        
        if (coinbaseResult && (
          parseFloat(coinbaseResult.ethBalance || "0") > 0 ||
          parseFloat(coinbaseResult.tobyBalance?.balance || "0") > 0 ||
          parseFloat(coinbaseResult.taboshiBalance?.balance || "0") > 0 ||
          parseFloat(coinbaseResult.patienceBalance?.balance || "0") > 0
        )) {
          setBalanceSource("coinbase")
          setStatus("✅ Balances loaded!")
        } else {
          // Fallback to server balances (uses multiple RPC endpoints)
          setStatus("Loading token balances (fallback)...")
          const serverResult = await serverBalances.fetchBalances(result.address)
          
          if (serverResult) {
            setBalanceSource("basescan")
          }
          setStatus("✅ Balances loaded!")
        }

        // Force refresh market data with wallet info
        const newHolderData = await fetchHolderCounts(true)
        setHolderCounts(newHolderData)
        setLastRefreshTime(new Date())

        // Fetch user points for wallet user - pass address directly to avoid stale closure
        const pointsData = await fetchUserPoints(result.address)
        if (pointsData) {
          setUserPoints(pointsData.points)
          setTokenValue(pointsData.tokenValue)
        }

        // After wallet connection success, add this code:
        if (result.address) {
          // Fetch Base App profile for the connected wallet
          setStatus("Loading Base App profile...")
          const baseProfile = await baseAppProfileService.fetchBaseAppProfile(result.address)

          if (baseProfile) {
            setStatus(`Connected as ${baseProfile.username || baseProfile.displayName || "Base User"}`)

            // Update the user profile in the database with Base App data
            try {
              const profileUpdateResponse = await walletFetch("/api/auth/points", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  walletAddress: result.address,
                  baseAppProfile: baseProfile,
                }),
              })

              if (profileUpdateResponse.ok) {
              }
            } catch (profileError) {
              console.warn("Failed to save Base App profile:", profileError)
            }
          }
        }

        await triggerHaptic("heavy")
        const sourceText = balanceSource === "coinbase" ? "Coinbase Developer Platform" : "BaseScan"
        setStatus(`${walletName} connected and balances loaded via ${sourceText}!`)
      } catch (error) {
        console.error("Post-connect loading error:", error)
      }
    },
    [triggerHaptic, wallet, serverBalances, coinbaseBalances, fetchHolderCounts, balanceSource, fetchUserPoints],
  )

  const handleConnectWallet = useCallback(
    async (chosen?: WalletOption, switching = false, address?: string, fresh = false) => {
      try {
        await triggerHaptic("light")
        setStatus(chosen ? `Connecting to ${chosen.name}...` : "Connecting wallet...")

        setShowWalletPicker(false)
        const result = chosen
          ? await wallet.connectWallet({ method: chosen.method, rdns: chosen.rdns, picker: switching && !address, address, fresh })
          : await wallet.connectWallet()
        if (result) {
          setShowWalletPicker(false)
          setStatus(`${result.walletName} connected: ${result.address.slice(0, 6)}...${result.address.slice(-4)}`)
          void loadConnectedWallet(result)
        }
      } catch (error) {
        // Picker flows show their error inside the modal; only report on the page when
        // there was no picker (direct connect), so the message never appears twice.
        if (!(error instanceof AccountChoiceRequired)) {
          console.error("Wallet connection error:", error)
          if (!chosen) setStatus(error instanceof Error ? error.message : "Failed to connect wallet.")
          else setStatus("")
        }
        throw error
      }
    },
    [triggerHaptic, wallet, loadConnectedWallet],
  )

  // Web browsers get a choice of wallets; mini-app hosts (Farcaster, Base App) already
  // know which wallet the user has, so connect straight away.
  const handleEnterSwamp = useCallback(() => {
    if (privyBridge.enabled) {
      // Never show the old injected-wallet picker on the configured browser
      // path. Retry an existing chosen wallet's session only from this explicit
      // button; automatic reconnect itself never prompts.
      if (privyBridge.selectedAddress && privyBridge.sessionError) {
        void privyBridge.selectWallet(privyBridge.selectedAddress).catch(() => {})
      } else {
        privyBridge.login()
      }
      return
    }
    if (wallet.isLoading) return
    const hasChoice = wallet.walletOptions.length > 1
    if (!isFarcasterEnvironment && !isCoinbaseEnvironment && hasChoice) {
      setShowWalletPicker(true)
      return
    }
    handleConnectWallet().catch(() => {})
  }, [wallet.walletOptions.length, wallet.isLoading, isFarcasterEnvironment, isCoinbaseEnvironment, handleConnectWallet, privyBridge])

  const handleDisconnectWallet = useCallback(async () => {
    await triggerHaptic("light")
    await wallet.disconnectWallet()
    setPointsRevealed(false)
    setUserPoints(null)
    setStatus("Wallet disconnected")
  }, [wallet, triggerHaptic])

  // EDIT PROFILE HANDLERS
  const handleSaveProfile = useCallback(async () => {
    if (!wallet.address && !user?.fid) {
      setProfileSaveMsg("Please connect wallet first")
      return
    }
    setIsSavingProfile(true)
    setProfileSaveMsg("")

    const payload = {
      fid: user?.fid || null,
      walletAddress: wallet.address,
      displayName: editName.trim(),
      pfpUrl: editPfpUrl.trim() || null,
    }

    try {
      const response = await profileFetch(sdk, "/api/update-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }, wallet.address)

      const result = await response.json()
      
      if (result.success) {
        setProfileSaveMsg("Profile updated!")
        // Update local state immediately
        setSavedProfile({
          displayName: editName.trim(),
          pfpUrl: editPfpUrl.trim() || undefined,
          hasCustomProfile: true,
        })
        setTimeout(() => {
          setShowEditProfile(false)
        }, 800)
      } else {
        setProfileSaveMsg(result.error || "Failed to save")
      }
    } catch (err) {
      console.error("[v0] Profile save error:", err)
      setProfileSaveMsg("Error saving profile")
    } finally {
      setIsSavingProfile(false)
    }
  }, [wallet.address, user, editName, editPfpUrl, sdk])

  const handlePfpUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith("image/")) {
      setProfileSaveMsg("Please select an image file")
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setProfileSaveMsg("Image must be under 2MB")
      return
    }

    setIsUploadingPfp(true)
    setProfileSaveMsg("")

    try {
      const formData = new FormData()
      formData.append("file", file)

      const response = await profileFetch(sdk, "/api/upload-pfp", {
        method: "POST",
        body: formData,
      }, wallet.address)

      const result = await response.json()
      if (result.url) {
        setEditPfpUrl(result.url)
        setProfileSaveMsg("Image uploaded!")
      } else {
        setProfileSaveMsg(result.error || "Upload failed")
      }
    } catch {
      setProfileSaveMsg("Upload error")
    } finally {
      setIsUploadingPfp(false)
    }
  }, [sdk, wallet.address])

  const openEditProfile = useCallback(() => {
    // Pre-fill with current user data based on profile source priority:
    // 1. Saved custom profile (highest priority)
    // 2. Farcaster profile (if authenticated)
    // 3. Base App profile (if connected with Base name/ENS)
    // 4. Wallet address fallback
    
    let defaultName = ""
    let defaultPfp = ""
    
    // Use saved profile if available (custom edits)
    if (savedProfile?.displayName) {
      defaultName = savedProfile.displayName
      defaultPfp = savedProfile.pfpUrl || ""
    } else if (user?.fid) {
      // Farcaster user - use their Farcaster profile
      defaultName = user.displayName || user.username || ""
      defaultPfp = user.pfpUrl || ""
    } else if (wallet.baseAppProfile?.username || wallet.baseAppProfile?.baseName) {
      // Base App user with Base Name or ENS
      defaultName = wallet.baseAppProfile.displayName || wallet.baseAppProfile.baseName || wallet.baseAppProfile.username || ""
      defaultPfp = wallet.baseAppProfile.pfpUrl || ""
    } else if (wallet.isConnected && wallet.address) {
      // Plain wallet user - generate a friendly default
      defaultName = `Toad ${wallet.address.slice(2, 8)}`
      defaultPfp = ""
    }
    
    setEditName(defaultName)
    setEditPfpUrl(defaultPfp)
    setProfileSaveMsg("")
    setShowEditProfile(true)
  }, [savedProfile, user, wallet.baseAppProfile, wallet.isConnected, wallet.address])

  // ENHANCED REVEAL FUNCTION - More robust with REAL live market data
  const handleReveal = useCallback(
    async (forceRefresh = false) => {
      if (isRefreshing) {
        return
      }

      try {
        setIsRefreshing(true)
        await triggerHaptic("medium")

        // Check if user can earn points
        const canEarnPoints = !cooldownStatus || cooldownStatus.canClaimReveal

        if (canEarnPoints) {
          setStatus("🔄 Refreshing market data and earning points...")
        } else {
          setStatus(`🔄 Refreshing market data... (${cooldownStatus.revealHoursLeft}h until next bonus)`)
        }

        // Step 1: Force refresh market data
        const [newHolderData, freshMarketData] = await Promise.all([fetchHolderCounts(true), marketData.refresh(true)])

        // Update UI immediately with fresh data
        setHolderCounts(newHolderData)
        setLastRefreshTime(new Date())

        // Step 2: Refresh wallet balances if connected
        if (wallet.isConnected && wallet.address && wallet.chainId === 8453) {
          // Try coinbase first, then fallback to server balances
          const coinbaseResult = await coinbaseBalances.fetchBalances(wallet.address, true)
          
          if (!coinbaseResult || (
            parseFloat(coinbaseResult.ethBalance || "0") === 0 &&
            parseFloat(coinbaseResult.tobyBalance?.balance || "0") === 0 &&
            parseFloat(coinbaseResult.taboshiBalance?.balance || "0") === 0 &&
            parseFloat(coinbaseResult.patienceBalance?.balance || "0") === 0
          )) {
            // Fallback to server balances
            await serverBalances.fetchBalances(wallet.address, true)
            setBalanceSource("basescan")
          } else {
            setBalanceSource("coinbase")
          }
        }

        // Step 3: Add activity points if authenticated OR wallet connected
        let pointsEarned = 0
        const currentAddress = wallet.address

        // Always try to add activity if user has wallet or authentication
        if (isAuthenticated || wallet.isConnected || currentAddress) {
          const activityResult = await addActivity("market_refresh", {
            tobyHolders: newHolderData.tobyHolders,
            taboshiHolders: newHolderData.taboshiHolders,
            patienceHolders: newHolderData.patienceHolders,
            hasWallet: wallet.isConnected,
            balanceSource: balanceSource,
            marketDataSource: freshMarketData?.source || newHolderData.source || "unknown",
            timestamp: Date.now(),
          }, currentAddress || undefined)

          if (activityResult) {
            pointsEarned = activityResult.pointsEarned || 0
          }

          // ALWAYS fetch points after reveal - pass address directly to avoid stale closure
          const pointsData = await fetchUserPoints(currentAddress || undefined)
          if (pointsData) {
            setUserPoints(pointsData.points)
            setTokenValue(pointsData.tokenValue)
            setPointsRevealed(true)
          }
        }

        // Step 4: Show success message
        const accuracyText =
          newHolderData.accuracy === "high" ? " (Verified)" : newHolderData.accuracy === "medium" ? " (Live)" : ""
        const sourceText = balanceSource === "coinbase" ? "Coinbase API" : "BaseScan"
        const walletText = wallet.isConnected && wallet.chainId === 8453 ? ` • ${sourceText} Updated` : ""
        const pointsText = pointsEarned > 0 ? ` • +${pointsEarned} Points Earned!` : ""

        setStatus(`✅ Market data refreshed${accuracyText}${walletText}${pointsText}`)

        // Clear success message after 4 seconds
        setTimeout(() => {
          setStatus("Ready to claim, toad!")
        }, 4000)
      } catch (error) {
        console.error("Reveal error:", error)
        setStatus("❌ Failed to refresh data - using cached values")

        setTimeout(() => {
          setStatus("Ready to claim, toad!")
        }, 3000)
      } finally {
        setIsRefreshing(false)
      }
    },
    [
      isRefreshing,
      cooldownStatus,
      triggerHaptic,
      fetchHolderCounts,
      wallet,
      serverBalances,
      coinbaseBalances,
      balanceSource,
      isAuthenticated,
      addActivity,
      fetchUserPoints,
      marketData,
    ],
  )

  // ENHANCED MYSTICAL TOAD LORE SHARE FUNCTION - Works in all environments
  const handleShareApp = useCallback(async () => {
    try {
      await triggerHaptic("medium")

      const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || (typeof window !== "undefined" ? window.location.origin : "")
      // X and Warpcast cache link previews per URL for days; a versioned query forces a fresh scrape of the new art.
      const shareUrl = `${baseUrl}/?lore=keeper2`

      // Mystical Toad Lore Share Text
      const shareText = `🌀 three elements. one pond. 🐸

🟦 toby · the blue current · ${holderCounts.tobyMarketCap} mc
🍃 taboshi · the leaf of growth · ${holderCounts.taboshiMarketCap} mc
🔺 patience · the fire that endures · ${holderCounts.patienceMarketCap} mc

the impatient reward the patient.
study the lore. be bushido. ⛩️

${shareUrl}`

      // For Farcaster environment with composeCast capability
      if (
        isAuthenticated &&
        isFarcasterEnvironment &&
        capabilities.includes("actions.composeCast")
      ) {
        try {

          const result = await sdk.actions.composeCast({
            text: shareText,
            embeds: [shareUrl],
          })

          if (result?.cast) {
            // Cast was completed - award points
            const shareResult = await addActivity("app_share", {
              castCompleted: true,
              castHash: result.cast.hash,
              timestamp: Date.now(),
            })

            if (shareResult && shareResult.pointsEarned > 0) {
              setStatus(`🎉 Ancient Toad Lore Spread! +${shareResult.pointsEarned} mystical points earned!`)
              await triggerHaptic("heavy")

              // Refresh user points
              const pointsData = await fetchUserPoints()
              if (pointsData) {
                setUserPoints(pointsData.points)
                setTokenValue(pointsData.tokenValue)
              }
            } else {
              setStatus(`🎉 Mystical wisdom shared!`)
            }
          }
          return
        } catch (composeError) {
          console.warn("[v0] Compose cast failed, falling back to regular share", composeError)
        }
      }

      // For all other environments - use native share or clipboard
      try {
        if (
          typeof navigator !== "undefined" &&
          navigator.share &&
          /mobile|android|iphone|ipad|ipod/i.test(navigator.userAgent)
        ) {
          await navigator.share({
            title: "🌀 bushidØ toadz · three elements, one pond",
            text: shareText,
            url: shareUrl,
          })
          setStatus("🎉 Ancient wisdom shared across the digital realm!")
        } else {
          // Fallback to clipboard for desktop or when share API not available
          await navigator.clipboard.writeText(shareText)
          setStatus("📋 Mystical scroll copied to your digital grimoire!")
        }

        // Award points for sharing
        if (wallet.isConnected || isAuthenticated) {
          const shareResult = await addActivity("app_share", {
            shareCompleted: true,
            timestamp: Date.now(),
          })

          if (shareResult && shareResult.pointsEarned > 0) {
            setStatus(`🎉 Ancient wisdom shared! +${shareResult.pointsEarned} mystical points earned!`)

            const pointsData = await fetchUserPoints()
            if (pointsData) {
              setUserPoints(pointsData.points)
              setTokenValue(pointsData.tokenValue)
            }
          }
        }
      } catch (shareError) {
        console.error("[v0] Share error:", shareError)
        // Final fallback - always try clipboard
        try {
          await navigator.clipboard.writeText(shareText)
          setStatus("📋 Ancient wisdom preserved in your digital scroll!")
        } catch {
          setStatus("❌ Unable to share - please try again")
        }
      }
    } catch (error) {
      console.error("[v0] Share error:", error)
      setStatus("The mystical energies are disrupted...")
    }
  }, [
    triggerHaptic,
    isAuthenticated,
    isFarcasterEnvironment,
    capabilities,
    sdk,
    holderCounts,
    addActivity,
    fetchUserPoints,
    wallet.isConnected,
  ])

  // Share elemental claim; +75 points once per UTC day (server-enforced via award_share_points)
  const shareClaimForPoints = useCallback(async () => {
    if (!claimedLoot || sharingClaim) return
    setSharingClaim(true)

    try {
      const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

      // Embed the animated per-token reveal page. It carries OG + fc:frame meta,
      // so the cast preview shows this token's artwork card with the amount and
      // USD value, and opening it plays the same animation the claimer saw.
      const visual = getTokenVisual(claimedLoot.tokenInfo.symbol)
      const amount = Number(claimedLoot.tokens) || 0
      const usd = Number(claimedLoot.estimatedValueUSD) || 0
      const shareUrl = `${baseUrl}/share/claim?symbol=${encodeURIComponent(visual.symbol)}&amount=${amount}&usd=${usd}`

      const shareText = `ᛟ the elemental runes have spoken.\n\n${visual.symbol === "TOBY" ? "🟦" : visual.symbol === "PATIENCE" ? "🔺" : visual.symbol === "BUSHID0TOADZ7" ? "🌀" : "🍃"} ${formatTokenAmount(amount)} ${visual.displayName} (${formatUsd(usd)}) gathered from the sacred pond 🐸\n\neasy to claim. difficult to own. ⛩️ cast yours, toadgang.`

      // Share chain: in-app cast composer (Warpcast + Base App) -> native share
      // sheet -> clipboard -> open a web composer. Coinbase Wallet / Base webviews
      // often lack navigator.share, so every step needs a working fallback.
      let shared = false

      if (sdk?.actions?.composeCast) {
        try {
          await sdk.actions.composeCast({ text: shareText, embeds: [shareUrl] })
          shared = true
        } catch (err) {
          console.warn("composeCast unavailable, falling back:", err)
        }
      }

      if (!shared && typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
          await navigator.share({ title: "ᛟ elemental claim · bushidØ toadz", text: shareText, url: shareUrl })
          shared = true
        } catch (err) {
          if ((err as DOMException)?.name === "AbortError") {
            setStatus("Share cancelled.")
            return
          }
          console.warn("navigator.share failed, falling back:", err)
        }
      }

      if (!shared) {
        const payload = `${shareText}\n\n${shareUrl}`
        try {
          await navigator.clipboard.writeText(payload)
          setStatus("Share text copied. Paste it anywhere to spread the word.")
          shared = true
        } catch {
          const compose = `https://warpcast.com/~/compose?text=${encodeURIComponent(shareText)}&embeds[]=${encodeURIComponent(shareUrl)}`
          window.open(compose, "_blank", "noopener,noreferrer")
          shared = true
        }
      }

      // Award points via API
      // Server identifies the user from the Quick Auth token (Farcaster users only)
      const userFid = user?.fid || null
      if (userFid) {
        const res = await authFetch(sdk, "/api/share-claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ claimTxHash: claimedLoot.transactionHash }),
        })
        const result = await res.json()
        if (result.success) {
          setHasSharedClaim(true)
          setStatus(`+${result.pointsAwarded} points for spreading the elemental wisdom!`)
          const pointsData = await fetchUserPoints()
          if (pointsData) {
            setUserPoints(pointsData.points)
            setTokenValue(pointsData.tokenValue)
          }
        } else if (result.alreadyShared) {
          setHasSharedClaim(true)
          setStatus("You already earned share points today.")
        }
      }
    } catch (err) {
      console.error("Share claim error:", err)
      setStatus("Share didn't go through. Try again or use the cast button.")
    } finally {
      setSharingClaim(false)
    }
  }, [claimedLoot, sharingClaim, sdk, user, fetchUserPoints])

  // Dev-only: ?previewClaim=confirm|success renders the claim modals with sample data for design review.
  // Stripped from production builds (NODE_ENV is inlined).
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return
    const mode = new URLSearchParams(window.location.search).get("previewClaim")
    if (!mode) return
    setUserPoints((p: any) => ({ ...(p || {}), availablePoints: 525 }))
    if (mode === "confirm") {
      setTokenValue({ tokens: 0, pointsRequired: 500, estimatedValueUSD: 0.0525, tokenPrice: 0 })
      setShowConfirmClaim(true)
    } else {
      setClaimedLoot({
        tokens: 0.00708,
        tokenInfo: { symbol: "TABOSHI", name: "TABOSHI", emoji: "🍃" },
        recipientAddress: "0xe5A175fE4127e4B2772046c9928813110701e1Ad",
        transactionHash: "0x9f2c4be1a0d3c7e8b5a6f1e2d3c4b5a69788a1b2c3d4e5f60718293a4b5c6d7e",
        baseScanUrl: "https://basescan.org/tx/0x9f2c4be1a0d3c7e8b5a6f1e2d3c4b5a69788a1b2c3d4e5f60718293a4b5c6d7e",
        live: true,
        pointsUsed: 525,
        estimatedValueUSD: 0.0315,
      })
      setShowLootModal(true)
    }
  }, [])

  // Update weekly countdown timer every second
  useEffect(() => {
    const updateCountdown = () => {
      const { display } = getTimeUntilSundayReset()
      setWeeklyCountdown(display)
    }

    // Update immediately
    updateCountdown()

    // Then update every second
    const interval = setInterval(updateCountdown, 1000)
    return () => clearInterval(interval)
  }, [])

  // Persist a Mini App notification token. Farcaster tokens are managed by Neynar
  // via the manifest webhook, but Base App forked off that pipeline -- it is NOT
  // relayed by Neynar -- so we must capture its { url, token } ourselves and store
  // it with app_fid 309857 so the daily cron can deliver to it directly.
  const captureNotificationToken = useCallback(
    async (details: any) => {
      try {
        const token = details?.token
        const url = details?.url
        if (!token || !url) return
        const fid = user?.fid ?? contextFid
        if (!fid) {
          pendingNotificationRef.current = details // retry once a FID loads
          return
        }
        pendingNotificationRef.current = null
        await authFetch(sdk, "/api/save-notification-token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token,
            url,
            appFid: isBaseApp ? 309857 : 9152,
          }),
        })
      } catch (err) {
        console.error("[v0] Failed to save notification token:", err)
      }
    },
    [user?.fid, contextFid, isBaseApp, sdk],
  )

  // Retry saving a notification token captured before the FID was known.
  useEffect(() => {
    if ((user?.fid || contextFid) && pendingNotificationRef.current) {
      void captureNotificationToken(pendingNotificationRef.current)
    }
  }, [user?.fid, contextFid, captureNotificationToken])

  const hasAddAction = typeof sdk?.actions?.addMiniApp === "function" || typeof sdk?.actions?.addFrame === "function"
  const addActionSupported = supportsAddMiniApp({
    isMiniApp: !!sdk && isSDKReady && isMiniAppEnvironment,
    isBaseApp,
    hasAddAction,
    capabilities,
  })
  const canShowAddAppItem = addActionSupported && miniAppStatus !== "unknown" &&
    (miniAppStatus === "not-added" || (hasAddedApp && !hasNotifications))

  const captureNotificationTokenRef = useRef(captureNotificationToken)
  useEffect(() => {
    captureNotificationTokenRef.current = captureNotificationToken
  }, [captureNotificationToken])

  // Commit a synchronous ref AND React state together. A lifecycle event may
  // arrive while awaiting context, and prompt guards must observe it before render.
  const updateMiniAppEvidence = useCallback((action: Parameters<typeof reduceMiniAppEvidence>[1]) => {
    const evidence = reduceMiniAppEvidence(miniAppEvidenceRef.current, action)
    miniAppEvidenceRef.current = evidence
    setMiniAppEvidence(evidence)
    const resolved = resolveMiniAppState(evidence)
    if (resolved.status === "added") writeStorage(localStorage, APP_ADDED_KEY, "true")
    else if (evidence.initialized) removeStorage(localStorage, APP_ADDED_KEY)
    if (action.type === "removed") {
      removeStorage(localStorage, APP_ADDED_KEY)
      setReminderHint(false)
    }
    if (resolved.hasNotifications) {
      removeStorage(localStorage, ADD_SNOOZE_KEY)
      setShowReminderBanner(false)
      setReminderHint(false)
    }
    return evidence
  }, [])

  useEffect(() => {
    miniAppEvidenceRef.current = miniAppEvidence
  }, [miniAppEvidence])

  // Subscribe before awaiting context. It is a promise in SDK 0.1.x, not an object
  // or method; its launch snapshot must not overwrite a newer native event.
  useEffect(() => {
    if (!isSDKReady || !isMiniAppEnvironment || !sdk || typeof sdk.on !== "function") return
    let cancelled = false
    automaticAddPromptOpenedRef.current = false
    if (previousMiniAppSdkRef.current !== sdk) {
      notificationStatusFetchedRef.current = null
      previousMiniAppSdkRef.current = sdk
    }
    miniAppContextRef.current = null
    updateMiniAppEvidence({ type: "initialize", localAdded: readStorage(localStorage, APP_ADDED_KEY) === "true" })

    const onMiniAppAdded = (event?: any) => {
      updateMiniAppEvidence({ type: "added", hasNotificationDetails: !!event?.notificationDetails })
      if (event?.notificationDetails) void captureNotificationTokenRef.current(event.notificationDetails)
    }
    const onMiniAppRemoved = () => updateMiniAppEvidence({ type: "removed" })
    const onNotificationsEnabled = (event?: any) => {
      updateMiniAppEvidence({ type: "notificationsEnabled" })
      if (event?.notificationDetails) void captureNotificationTokenRef.current(event.notificationDetails)
    }
    const onNotificationsDisabled = () => updateMiniAppEvidence({ type: "notificationsDisabled" })
    const subscriptions = [
      ["miniAppAdded", onMiniAppAdded],
      ["miniAppRemoved", onMiniAppRemoved],
      ["notificationsEnabled", onNotificationsEnabled],
      ["notificationsDisabled", onNotificationsDisabled],
    ] as const
    for (const [event, listener] of subscriptions) sdk.on(event, listener)

    const initialize = async () => {
      try {
        const context = await readMiniAppContext(sdk)
        if (cancelled || !context?.client) return // unknown: all add UI remains hidden
        miniAppContextRef.current = context
        const fid = Number(context.user?.fid)
        const clientFid = Number(context.client.clientFid)
        if (Number.isSafeInteger(fid) && fid > 0) setContextFid(fid)
        updateMiniAppEvidence({ type: "context", context })
        if (context.client.notificationDetails) {
          void captureNotificationTokenRef.current(context.client.notificationDetails)
        }
        if (!Number.isSafeInteger(fid) || fid <= 0 || !Number.isSafeInteger(clientFid) || clientFid <= 0) return
        const requestKey = `${fid}:${clientFid}`
        if (notificationStatusFetchedRef.current === requestKey) return
        notificationStatusFetchedRef.current = requestKey

        try {
          const { res, via } = await authFetchDetailed(sdk, `/api/notification-status?fid=${fid}&appFid=${clientFid}`)
          // Wallet-linked identities cannot prove another Farcaster FID's tokens.
          const status = via === "quickauth" && res.ok ? await res.json() : null
          if (!cancelled && status?.canReceiveNotifications === true) {
            updateMiniAppEvidence({ type: "serverToken" })
          }
        } catch {
          // Current host state still works when token evidence is unavailable.
        }
      } catch {
        // Keep unknown state hidden on SDK errors; never guess based on the UA.
      }
    }
    void initialize()
    return () => {
      cancelled = true
      for (const [event, listener] of subscriptions) sdk.off(event, listener)
    }
  }, [sdk, isSDKReady, isMiniAppEnvironment, updateMiniAppEvidence])

  // A single low-level call site handles all add and notification-only actions.
  // Nothing in claim/reveal completion invokes it; the latter is user-initiated.
  const requestAddMiniApp = useCallback(
    async ({ automatic = false, notificationsOnly = false }: { automatic?: boolean; notificationsOnly?: boolean } = {}) => {
      const initial = resolveMiniAppState(miniAppEvidenceRef.current)
      if (!sdk || !isSDKReady || !isMiniAppEnvironment || !addActionSupported || initial.status === "unknown") return false
      if (!canRequestAddMiniApp(miniAppEvidenceRef.current, { automatic, notificationsOnly }, {
        automaticPromptOpened: automatic && automaticAddPromptOpenedRef.current,
        sessionPrompted: automatic && !!readStorage(sessionStorage, ADD_SESSION_KEY),
        snoozed: automatic && isSnoozed(readStorage(localStorage, ADD_SNOOZE_KEY)),
      }, !!sdk && isSDKReady && isMiniAppEnvironment && addActionSupported)) return false
      if (addPromptPromiseRef.current) return addPromptPromiseRef.current

      const promptPromise = (async () => {
        try {
          if (typeof sdk.isInMiniApp === "function" && !(await sdk.isInMiniApp())) return false
          const context = miniAppContextRef.current ?? (await readMiniAppContext(sdk))
          if (!context?.client) return false
          miniAppContextRef.current = context

          // Re-read refs after awaits so a native event or a background server
          // response before this call cannot result in a redundant prompt.
          if (!canRequestAddMiniApp(miniAppEvidenceRef.current, { automatic, notificationsOnly }, {
            automaticPromptOpened: automatic && automaticAddPromptOpenedRef.current,
            sessionPrompted: automatic && !!readStorage(sessionStorage, ADD_SESSION_KEY),
            snoozed: automatic && isSnoozed(readStorage(localStorage, ADD_SNOOZE_KEY)),
          }, addActionSupported)) return false
          const actions = sdk.actions
          const addFn = actions?.addMiniApp ?? actions?.addFrame
          if (typeof addFn !== "function") return false
          if (automatic) {
            // Only a genuine automatic prompt consumes the session allowance.
            if (readStorage(sessionStorage, ADD_SESSION_KEY) || isSnoozed(readStorage(localStorage, ADD_SNOOZE_KEY))) return false
            writeStorage(sessionStorage, ADD_SESSION_KEY, "1")
            automaticAddPromptOpenedRef.current = true
          }

          const result = await addFn.call(actions)
          if (!result || (result && result.added === false)) {
            if (result?.reason === "rejected_by_user") {
              writeStorage(localStorage, ADD_SNOOZE_KEY, String(Date.now() + ADD_SNOOZE_MS))
            }
            return false
          }

          updateMiniAppEvidence({ type: "added", hasNotificationDetails: !!result.notificationDetails })
          if (context.user?.fid) setContextFid(Number(context.user.fid))
          if (result.notificationDetails) await captureNotificationTokenRef.current(result.notificationDetails)
          if (!automatic) {
            await triggerHaptic("heavy")
            setStatus(result.notificationDetails
              ? "Daily reminders are on."
              : "Turn on notifications from the app menu for daily reminders.")
          }
          return true
        } catch (err: any) {
          const msg = `${String(err?.name ?? "")} ${String(err?.message ?? "")}`
          if (/reject/i.test(msg)) {
            writeStorage(localStorage, ADD_SNOOZE_KEY, String(Date.now() + ADD_SNOOZE_MS))
            if (!automatic && !notificationsOnly) setStatus("No worries, add anytime from the menu")
          } else {
            console.warn("[add-mini-app] prompt failed:", msg.trim())
          }
          return false
        }
      })()
      addPromptPromiseRef.current = promptPromise
      try {
        return await promptPromise
      } finally {
        if (addPromptPromiseRef.current === promptPromise) addPromptPromiseRef.current = null
      }
    }, [sdk, isSDKReady, isMiniAppEnvironment, addActionSupported, triggerHaptic, updateMiniAppEvidence],
  )

  useEffect(() => {
    setReturningVisit(noteVisit(localStorage))
    if (process.env.NODE_ENV === "development") {
      const mode = new URLSearchParams(window.location.search).get("previewNotify")
      if (mode === "added" || mode === "new") setPreviewNotify(mode)
    }
  }, [])

  // Only auto-prompt a confirmed not-added first-time visitor, at most once per browser session.
  // Returning visitors get the quieter gold reminder card below instead of the native popup.
  useEffect(() => {
    if (!addActionSupported || !miniAppEvidence.initialized || miniAppStatus !== "not-added") return
    if (returningVisit !== false) return
    if (readStorage(sessionStorage, ADD_SESSION_KEY) || isSnoozed(readStorage(localStorage, ADD_SNOOZE_KEY))) return
    const timer = setTimeout(() => void requestAddMiniApp({ automatic: true }), 1500)
    return () => clearTimeout(timer)
  }, [addActionSupported, miniAppEvidence.initialized, miniAppStatus, requestAddMiniApp, returningVisit])

  // Gold reminder card, at most once every 3 days (REMINDER_BANNER_MS): added users with
  // notifications off, and returning users who have not added the app. A recent "no" to the
  // native add prompt (ADD_SNOOZE_KEY) also keeps it hidden for not-added users.
  useEffect(() => {
    if (returningVisit === null) return
    const notAdded = resolveMiniAppState(miniAppEvidence).status === "not-added"
    const showBanner = canShowNotificationReminder(miniAppEvidence, {
      supported: addActionSupported,
      initialized: miniAppEvidence.initialized,
      snoozed:
        isSnoozed(readStorage(localStorage, REMINDER_BANNER_KEY)) ||
        (notAdded && isSnoozed(readStorage(localStorage, ADD_SNOOZE_KEY))),
      returning: returningVisit,
      autoPromptedThisSession: automaticAddPromptOpenedRef.current || !!readStorage(sessionStorage, ADD_SESSION_KEY),
    })
    if (!showBanner) {
      setShowReminderBanner(false)
      return
    }
    // Showing it starts the 3-day window, so it never reappears on every launch.
    writeStorage(localStorage, REMINDER_BANNER_KEY, String(Date.now() + REMINDER_BANNER_MS))
    setShowReminderBanner(true)
  }, [miniAppEvidence, addActionSupported, returningVisit])

  const snoozeReminder = useCallback(() => {
    writeStorage(localStorage, REMINDER_BANNER_KEY, String(Date.now() + REMINDER_BANNER_MS))
    setShowReminderBanner(false)
    setPreviewNotify(null)
  }, [])

  const handleReminderBanner = useCallback(async () => {
    const latest = resolveMiniAppState(miniAppEvidenceRef.current)
    if (latest.hasNotifications) {
      setShowReminderBanner(false)
      return
    }
    setReminderBusy(true)
    try {
      const ok =
        latest.status === "added"
          ? await requestAddMiniApp({ notificationsOnly: true })
          : await requestAddMiniApp({})
      if (ok) {
        setShowReminderBanner(false)
        setPreviewNotify(null)
        return
      }
      // Some already-added hosts require the native menu to deliver new tokens.
      setReminderHint(true)
    } finally {
      setReminderBusy(false)
    }
  }, [requestAddMiniApp])

  // ENHANCED claim loot function - FIXED for all environments
  const handleClaimLoot = useCallback(async () => {
    if (!isAuthenticated && !wallet.isConnected) {
      setStatus("Please connect a wallet or authenticate with Farcaster first.")
      return
    }

    if (!userPoints?.availablePoints || userPoints.availablePoints < 1) {
      setStatus("Need at least 1 point to claim elemental tokens!")
      return
    }

    setShowConfirmClaim(true)
  }, [isAuthenticated, wallet.isConnected, userPoints])

  // Confirm and execute the claim
  const confirmClaimLoot = useCallback(async () => {
    setShowConfirmClaim(false)
    setIsClaimingLoot(true)

    try {
      await triggerHaptic("heavy")
      setStatus("Preparing claim...")

      const recipientAddr = wallet.isConnected ? wallet.address : user?.verifications?.[0] || wallet.address

      // Step 0: PREFLIGHT -- ask the server whether this claim can succeed BEFORE
      // the user is asked to pay anything. This runs every rule the real claim
      // enforces (points, cooldowns, daily limit, account age) plus a live check
      // that the distribution wallet can actually pay out a reward. Without it,
      // users were charged the fee and then told "Not enough TABOSHI in wallet".
      // Step -1: wallet-only users sign in with SIWE FIRST, so a rejected
      // signature never costs them the claim fee.
      if (!isAuthenticated && wallet.isConnected && wallet.address) {
        if (!(await hasWalletSession(wallet.address))) setStatus("Sign the message in your wallet to verify ownership...")
        const siweProvider = await getSigningProvider(sdk)
        if (!siweProvider) throw new Error("Wallet provider unavailable for sign-in")
        await ensureWalletSession(siweProvider as any, wallet.address)
      }

      setStatus("Checking claim availability...")
      const preflightHeaders: Record<string, string> = { "Content-Type": "application/json" }
      const preflightRes = await authFetch(sdk, "/api/auth/claim/preflight", {
        method: "POST",
        headers: preflightHeaders,
        body: JSON.stringify({
          userFid: isAuthenticated ? user?.fid : undefined,
          walletAddress: !isAuthenticated && wallet.isConnected ? wallet.address : undefined,
          recipientAddress: recipientAddr,
        }),
      })
      const preflight = await preflightRes.json().catch(() => ({ canClaim: false }))
      if (!preflight?.canClaim) {
        setStatus(preflight?.reason || "Claim is not available right now. You have not been charged.")
        setIsClaimingLoot(false)
        return
      }

      // Step 1: Send $0.017 ETH fee to distribution wallet
      const CLAIM_FEE = "0.000005" // ~$0.017 at ~$3400/ETH
      let feeTxHash: string | null = null

      try {
        // Fetch distribution wallet from lightweight endpoint (no RPC calls, no rate limits)
        const configRes = await fetch("/api/claim-config")
        const configData = await configRes.json()
        const distributionWalletAddress = configData.distributionWallet

        if (!distributionWalletAddress) {
          throw new Error("Distribution wallet not configured")
        }

        setStatus("Confirm fee in your wallet ($0.017)...")

        const feeValueWei = ethers.parseEther(CLAIM_FEE)
        const feeValueHex = "0x" + feeValueWei.toString(16)

        // Wallet-agnostic fee sender. CRITICAL: smart contract wallets (Farcaster
        // mobile, Coinbase Smart Wallet, EIP-7702 "upgraded" EOAs) return a
        // UserOperation hash from `eth_sendTransaction` -- NOT a real tx hash -- so
        // the server can never find the receipt and the claim fails. The EIP-5792
        // `wallet_sendCalls` flow is supported by those wallets and yields the REAL
        // on-chain transaction hash via `wallet_getCallsStatus`. We try it first and
        // fall back to `eth_sendTransaction` for plain EOAs that don't support 5792
        // (which already return a real tx hash).
        let feeAlreadyConfirmed = false
        const sendFeeViaProvider = async (
          provider: any,
          fromAddr: string,
        ): Promise<string> => {
          const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

          // A user rejection must NEVER trigger a fallback -- re-prompting would
          // nag the user to pay a fee they just declined.
          const isUserRejection = (err: any) => {
            const m = (err?.message || "").toLowerCase()
            return (
              err?.code === 4001 ||
              m.includes("user rejected") ||
              m.includes("user denied") ||
              m.includes("rejected the request") ||
              m.includes("cancelled") ||
              m.includes("canceled")
            )
          }

          // Fallback for wallets without EIP-5792 support.
          // CRITICAL: set an explicit gas limit. The fee recipient is an
          // EIP-7702 UPGRADED smart account (it has contract code), so receiving
          // ETH executes code and needs more than the bare 21,000 gas. Wallets
          // like Farcaster's default a "simple transfer" to 21,000 without
          // simulating -> the transfer REVERTS out-of-gas on-chain (verified:
          // failed fee txs had gas=21000, status=0x0). 100k is plenty; unused
          // gas is refunded, so this costs the user nothing extra.
          const sendViaLegacyTx = async (): Promise<string> => {
            const txHash = await provider.request({
              method: "eth_sendTransaction",
              params: [
                {
                  from: fromAddr,
                  to: distributionWalletAddress,
                  value: feeValueHex,
                  gas: "0x186a0", // 100,000 gas
                },
              ],
            })
            return txHash as string
          }

          // --- Phase 1: submit via EIP-5792 ---------------------------------
          // ONLY a failure of the submit call itself is safe to retry with
          // eth_sendTransaction. Once wallet_sendCalls returns an id the fee may
          // already be in flight, so any later failure must never re-send.
          let callsId: string | undefined
          try {
            const sendCallsResult = await provider.request({
              method: "wallet_sendCalls",
              params: [
                {
                  version: "1.0",
                  chainId: "0x2105", // Base mainnet (8453)
                  from: fromAddr,
                  // NOT atomicRequired: we send a single call, so atomicity is
                  // irrelevant -- and hosts like Base App / Farcaster mobile reject
                  // atomicRequired with "Atomic batch execution is not supported".
                  atomicRequired: false,
                  calls: [{ to: distributionWalletAddress, value: feeValueHex }],
                },
              ],
            })
            // Result may be a string id (older) or { id } (newer spec).
            const id = typeof sendCallsResult === "string" ? sendCallsResult : sendCallsResult?.id
            if (!id) throw new Error("wallet_sendCalls returned no id")
            callsId = id
          } catch (err: any) {
            if (isUserRejection(err)) throw err
            // Anything else means the batch was never accepted, so falling back is
            // safe. Do NOT allowlist specific codes/messages here: the Farcaster
            // WEB client proxies to wallets that lack EIP-5792 and surfaces the
            // refusal as viem's UnknownRpcError -- code -1, "An unknown RPC error
            // occurred." -- which matches no method-specific check and previously
            // aborted the whole claim instead of falling back.
            return await sendViaLegacyTx()
          }

          // --- Phase 2: submitted -> poll for the real tx hash (up to ~60s) ---
          for (let i = 0; i < 30; i++) {
            await sleep(2000)
            let statusRes: any
            try {
              statusRes = await provider.request({
                method: "wallet_getCallsStatus",
                params: [callsId],
              })
            } catch {
              continue
            }
            const receipts = statusRes?.receipts
            if (receipts && receipts.length > 0 && receipts[0]?.transactionHash) {
              // A receipt with a real tx hash exists -> the batch landed on-chain,
              // so no need for the (CORS-prone) client-side receipt poll below.
              feeAlreadyConfirmed = true
              return receipts[0].transactionHash as string
            }
          }
          throw new Error("Fee confirmation timed out. Please try again.")
        }

        // TEMP DIAGNOSTICS (claim fee) -- remove once the Farcaster web claim is
        // confirmed working. Shows which of the three provider branches runs.

        if (isBaseApp) {
          // Base App forked off the Farcaster Mini App SDK and now uses the
          // standard wagmi/viem stack (Coinbase Smart Wallet). Sending through
          // the old sdk.wallet provider does NOT surface a prompt here, so route
          // the fee transaction through wagmi instead.
          feeTxHash = await sendClaimFeeViaWagmi(distributionWalletAddress, feeValueWei)
        } else if (sdk?.wallet && (isFarcasterEnvironment || isMiniAppEnvironment)) {
          // Farcaster Mini App hosts use the SDK's EIP-1193 provider. Use the raw
          // provider directly; do NOT wrap in ethers.BrowserProvider (it can
          // mangle addresses or fail on iOS).
          const farcasterProvider = await sdk.wallet.getEthereumProvider()
          // The fee must be sent FROM an account the provider actually controls.
          // `recipientAddr` is the token DESTINATION -- often a Farcaster verified
          // address (e.g. a hardware wallet) that this provider does not hold --
          // and passing it as `from` makes the host reject the request. Resolve
          // the live account instead, matching the window.ethereum branch below.
          let farcasterFrom = recipientAddr
          try {
            const fcAccounts = (await farcasterProvider.request({
              method: "eth_requestAccounts",
            })) as string[]
            if (fcAccounts?.[0]) farcasterFrom = fcAccounts[0]
          } catch (e: any) {
            // Host refused account enumeration -- fall back to recipientAddr.
          }
          if (!farcasterFrom) {
            // Sending with a null `from` fails deep inside the provider as an
            // opaque RPC error, so surface something actionable instead.
            throw new Error("Could not determine your wallet address. Please reconnect and try again.")
          }
          // Uses wallet_sendCalls (EIP-5792) so smart wallets return a REAL tx hash.
          feeTxHash = await sendFeeViaProvider(farcasterProvider, farcasterFrom)
        } else {
          // Web: sign with the wallet the user connected (Coinbase Smart Wallet popup,
          // a specific EIP-6963 extension, ...) rather than whatever owns window.ethereum.
          const webProvider = await getSigningProvider(sdk)
          if (!webProvider) throw new Error("No wallet provider available")
          const accounts = (await webProvider.request({ method: "eth_requestAccounts" })) as string[]
          // In-app wallet browsers (Coinbase Wallet) can sit on another network; the legacy
          // eth_sendTransaction fallback would then send the fee on the wrong chain.
          await ensureBaseChain(webProvider as any)
          // Sign from the account shown in the UI (the user may have chosen a non-primary one).
          const fromAddr =
            accounts.find((a) => a.toLowerCase() === wallet.address?.toLowerCase()) ?? accounts[0]
          feeTxHash = await sendFeeViaProvider(webProvider as any, fromAddr)
        }

        setStatus("Fee sent! Waiting for confirmation...")

        // If wallet_sendCalls already returned a mined receipt, skip the redundant
        // client poll (public RPCs are CORS-blocked in the Farcaster web browser and
        // would just waste ~30s). The server verifies authoritatively via Alchemy.
        if (!feeAlreadyConfirmed) {
          const rpcUrls = [
            "https://mainnet.base.org",
            "https://base.llamarpc.com",
            "https://1rpc.io/base",
          ]
          let feeConfirmed = false
          for (let i = 0; i < 15; i++) {
            const rpcUrl = rpcUrls[i % rpcUrls.length]
            try {
              const res = await fetch(rpcUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  jsonrpc: "2.0", id: 1,
                  method: "eth_getTransactionReceipt",
                  params: [feeTxHash],
                }),
              })
              const json = await res.json()
              if (json.result && json.result.status === "0x1") {
                feeConfirmed = true
                break
              }
            } catch {
              // poll error, try next RPC
            }
            await new Promise((r) => setTimeout(r, 2000))
          }

          if (!feeConfirmed) {
            // Even if we can't confirm locally, proceed -- the server will verify
          }
        }
      } catch (feeError: any) {
        const msg = (feeError?.message || "").toLowerCase()
        if (
          msg.includes("user rejected") ||
          msg.includes("user denied") ||
          msg.includes("rejected the request") ||
          feeError?.name === "UserRejectedRequestError" ||
          feeError?.code === 4001
        ) {
          setStatus("Transaction cancelled.")
          setIsClaimingLoot(false)
          return
        }
        throw feeError
      }

      setStatus("Fee confirmed! Casting the elemental runes...")

      // Step 2: Call claim API with fee tx hash for verification
      let response: Response

      if (isAuthenticated && makeAuthenticatedRequest) {
        response = await makeAuthenticatedRequest("/api/auth/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recipientAddress: recipientAddr,
            userFid: user?.fid,
            feeTxHash,
          }),
        })
      } else if (wallet.isConnected && wallet.address) {
        // Wallet-only users are identified by the SIWE session cookie that was
        // established BEFORE the fee was paid (see Step -1 above).
        response = await walletFetch("/api/auth/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recipientAddress: wallet.address,
            walletAddress: wallet.address,
            feeTxHash,
          }),
        })
      } else {
        throw new Error("No authentication method available or wallet address missing")
      }

      if (!response.ok) {
        const errorData = await response.json()

        if (errorData.flagged) {
          setStatus("⛔ Wallet Blocked: This wallet has been flagged and cannot claim tokens.")
          await triggerHaptic("heavy")
          setTimeout(() => {
            setStatus("Ready to claim, toad!")
          }, 5000)
          return
        }

        // Handle specific server-side errors with user-friendly messages
        const errMsg = errorData.error || ""
        if (errMsg.includes("INSUFFICIENT_ETH") || errMsg.includes("ETH for gas") || errMsg.includes("not configured")) {
          setStatus("Distribution wallet issue - please notify the team!")
          await triggerHaptic("heavy")
          setTimeout(() => setStatus("Ready to claim, toad!"), 5000)
          setIsClaimingLoot(false)
          return
        }

        if (errMsg.includes("Insufficient points") || errMsg.includes("not enough")) {
          setStatus("Not enough points to claim. Earn more first!")
          await triggerHaptic("heavy")
          setTimeout(() => setStatus("Ready to claim, toad!"), 3000)
          setIsClaimingLoot(false)
          return
        }

        if (errMsg.includes("Cooldown") || errMsg.includes("already claimed") || response.status === 429) {
          setStatus(errMsg || "Claim cooldown active. Try again later.")
          await triggerHaptic("heavy")
          setTimeout(() => setStatus("Ready to claim, toad!"), 5000)
          setIsClaimingLoot(false)
          return
        }

        if (errMsg.includes("fee transaction has already been used")) {
          setStatus("Fee already used. Start a new claim.")
          await triggerHaptic("heavy")
          setTimeout(() => setStatus("Ready to claim, toad!"), 4000)
          setIsClaimingLoot(false)
          return
        }

        // Distribution submitted but not yet confirmed. The server PRESERVED the
        // user's points (no deduction), so reassure them and let them retry.
        if (errorData.pending || response.status === 503) {
          setStatus("Transfer pending - your points are safe. Please try claiming again in a minute.")
          await triggerHaptic("heavy")
          setTimeout(() => setStatus("Ready to claim, toad!"), 6000)
          setIsClaimingLoot(false)
          return
        }

        throw new Error(errMsg || `HTTP ${response.status}`)
      }

      const result = await response.json()

      if (result.success && result.claimParams) {
        // Server-side distribution: tokens already sent by the server
        const txHash = result.transactionHash


        // Instantly reset points to 0 in UI so user sees the deduction immediately
        setUserPoints((prev: any) => prev ? { ...prev, availablePoints: 0 } : prev)
        // Reset revealed state so user sees "?" until next reveal
        setPointsRevealed(false)

        // Also refresh from server in background (server already deducted them)
        fetchUserPoints()

        setClaimedLoot({
          tokens: Number.parseFloat(result.claimParams.tokenAmount),
          tokenInfo: {
            symbol: result.claimParams.tokenSymbol,
            name: result.claimParams.tokenName,
            emoji: result.claimParams.tokenEmoji,
          },
          recipientAddress: result.claimParams.recipientAddress || (wallet.isConnected ? wallet.address : user?.verifications?.[0] || wallet.address),
          transactionHash: txHash,
          baseScanUrl: txHash ? `https://basescan.org/tx/${txHash}` : undefined,
          live: true,
          pointsUsed: result.claimParams.points,
          estimatedValueUSD: result.claimParams.estimatedValueUSD,
        })

        setStatus(
          `Claimed ${Number.parseFloat(result.claimParams.tokenAmount).toFixed(2)} ${result.claimParams.tokenSymbol}!`,
        )
        setHasSharedClaim(false)
        setShowLootModal(true)
      } else {
        throw new Error(result.error || "Unknown claim error")
      }
    } catch (error: any) {
      console.error("[v0] Claim error:", error)

      let errorMessage = "Failed to claim elemental tokens"

      if (error.message?.includes("flagged") || error.message?.includes("Wallet Blocked")) {
        errorMessage = "Wallet Blocked: Cannot claim from this address."
      } else if (error.message?.includes("UnsupportedMethodError") || error.message?.includes("eth_getTransactionReceipt")) {
        // This should no longer happen with public RPC polling, but handle gracefully
        errorMessage = "Transaction was sent! Check BaseScan for confirmation. Your wallet does not support receipt polling."
      } else if (error.message?.includes("insufficient funds")) {
        errorMessage = "Insufficient ETH for gas. Please add more ETH to your wallet."
      } else if (error.message?.includes("user rejected") || error.message?.includes("User denied")) {
        errorMessage = "Transaction cancelled by user."
      } else if (error.message) {
        errorMessage = error.message
      }

      setStatus(errorMessage)
    } finally {
      setIsClaimingLoot(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- adding non-memoized helpers would recreate this every render
  }, [
    triggerHaptic,
    isAuthenticated,
    makeAuthenticatedRequest,
    wallet.isConnected,
    wallet.address,
    user,
    isFarcasterEnvironment,
    sdk,
    capabilities,
    fetchUserPoints,
  ])

  const isOnBase = wallet.chainId === 8453

  // Get current balance data based on source
  const currentBalances = balanceSource === "coinbase" ? coinbaseBalances : serverBalances

  // Show claim button for authenticated users OR wallet users in ALL environments
  const shouldShowClaimButton = (isAuthenticated || wallet.isConnected) && pointsRevealed && userPoints?.availablePoints >= 1

  // Check if user can claim today
  // const canClaimToday = () => {
  //   if (!nextClaimTime) return true
  //   return new Date() >= new Date(nextClaimTime)
  // }

  const navigateToPage = useCallback((path: string) => {
    if (typeof window !== "undefined") {
      // Pass user identity via URL params so sub-pages can identify the user
      // (Farcaster SDK context is lost on full page navigation because referrer changes)
      const params = new URLSearchParams()
      if (user?.fid) params.set("fid", String(user.fid))
      const addr = wallet?.address
      if (addr) params.set("wallet", addr)
      const qs = params.toString()
      window.location.href = qs ? `${path}?${qs}` : path
    }
  }, [user?.fid, wallet?.address])

  // Reduced loading timeout - don't hang on splash screen
  if (sdkLoading || authLoading) {
    return (
      <MobileOptimizedWrapper>
        <SafeAreaWrapper>
          {pointsToast && (
            <div
              role="status"
              className="fixed left-1/2 top-4 z-[100] w-[min(92vw,420px)] -translate-x-1/2 rounded-xl border border-yellow-400/70 bg-gradient-to-r from-blue-900 to-blue-700 px-4 py-3 text-sm font-medium text-yellow-100 shadow-lg"
              onClick={() => setPointsToast(null)}
            >
              {pointsToast}
            </div>
          )}
          <div className="min-h-screen bg-black flex justify-center items-center p-4" suppressHydrationWarning>
            <div className="bg-[#001F3F] border-2 border-[#3B82F6] rounded-lg p-6 text-white text-center max-w-md w-full">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#3B82F6] mx-auto mb-4"></div>
              <div className="mb-2 text-lg font-serif tracking-wide">Loading BushidØ Toadz...</div>
              <div className="text-sm text-gray-400">{status}</div>
              {(isFarcasterEnvironment || isCoinbaseEnvironment) && (
                <div className="text-xs text-gray-500 mt-2">
                  Environment: {isBaseApp ? "Base App" : isMiniAppEnvironment ? "Farcaster" : isFarcasterEnvironment ? "Farcaster" : "Coinbase Wallet"}
                  {" • "}
                  SDK: {sdkLoading ? "Loading..." : isSDKReady ? "Ready" : "Error"}
                  {" • "}
                  Auth: {authLoading ? "Loading..." : isAuthenticated ? "Ready" : "None"}
                  {isMobileEnvironment && " • Mobile"}
                </div>
              )}
            </div>
          </div>
          <XHandleLink />
        </SafeAreaWrapper>
      </MobileOptimizedWrapper>
    )
  }

  // MAIN UI - ALWAYS RENDERS with REAL LIVE data
  return (
    <MobileOptimizedWrapper>
      <SafeAreaWrapper>
        <div role="main" className="agent-clearance min-h-screen relative flex justify-center items-center p-3 sm:p-5" suppressHydrationWarning>
          <div
            className="fixed inset-0 bg-cover bg-center bg-no-repeat"
            style={{ backgroundImage: "url('/images/bg-leaf.png')" }}
            aria-hidden="true"
          />
          <div className="fixed inset-0 bg-[#001F3F]/80" aria-hidden="true" />
          {/* Community home (always) plus the optional Open-in-app chip for standalone mobile browsers */}
          <div
            className="fixed z-[100] flex items-start gap-1.5"
            style={{
              top: "max(0.75rem, env(safe-area-inset-top))",
              left: "max(0.75rem, env(safe-area-inset-left))",
            }}
          >
            <CommunityHomeChip
              inMiniApp={!!sdk && isSDKReady && isMiniAppEnvironment}
              openUrl={sdk?.actions?.openUrl}
            />
            {isMobileEnvironment && !isFarcasterEnvironment && !isCoinbaseEnvironment && (
              <OpenInAppChip embedded />
            )}
          </div>
          {(showReminderBanner || previewNotify) && (
            <div
              className="fixed inset-x-0 z-[90] flex justify-center"
              style={{ top: "calc(max(0.75rem, env(safe-area-inset-top)) + 3.25rem)" }}
            >
              <NotifyReminderCard
                added={previewNotify ? previewNotify === "added" : miniAppStatus === "added"}
                hint={reminderHint}
                busy={reminderBusy}
                onEnable={handleReminderBanner}
                onLater={snoozeReminder}
              />
            </div>
          )}
          <WalletCorner
            address={wallet.address}
            walletName={wallet.walletName}
            isConnected={wallet.isConnected}
            isLoading={wallet.isLoading}
            isOnBase={isOnBase}
            onConnect={handleEnterSwamp}
            onSwitch={() => setShowWalletPicker(true)}
            onDisconnect={handleDisconnectWallet}
          />
          <div className="relative z-10 w-full max-w-md overflow-x-hidden px-1 text-center text-white lg:max-h-[90vh] lg:overflow-y-auto lg:max-w-6xl lg:px-4 lg:text-left">
            {/* Three modules over the art: a market ticker across the top, then Your Will (left) and Pathways (right). Mobile stacks them. */}
            <div className="relative z-10 flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:[grid-template-areas:'title_title'_'ticker_ticker'_'will_paths'_'status_status']">

            <h1 className="flex justify-center pt-10 sm:pt-0 lg:justify-start lg:[grid-area:title]">
                <span className="sr-only">Bushid∅ Toadz</span>
                <img
                  src="/images/bushido-toadz-wordmark.png"
                  alt=""
                  aria-hidden="true"
                  width={1100}
                  height={249}
                  className="h-14 w-auto max-w-full drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] sm:h-16 lg:h-24"
                />
              </h1>

            <section
              aria-label="Market ticker"
              className="flex flex-col gap-2 rounded-lg border border-[#3B82F6]/60 bg-[#001F3F]/70 p-3 font-serif tracking-wide backdrop-blur-sm sm:p-4 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-x-6 lg:px-6 lg:py-3 lg:[grid-area:ticker] xl:flex-nowrap"
            >
              {(() => {
                // Pick the price % and holder delta for the currently-cycling timeframe.
                const tfLabel = statsTimeframe === "24h" ? "24H" : statsTimeframe === "7d" ? "7D" : "30D"
                const pick = (v24?: number, v7?: number, v30?: number) =>
                  statsTimeframe === "24h" ? v24 : statsTimeframe === "7d" ? v7 : v30

                const rows = [
                  {
                    label: "TOBY",
                    color: "text-blue-400",
                    mc: holderCounts.tobyMarketCap,
                    holders: holderCounts.tobyHolders,
                    holdersAccurate: holderCounts.tobyHoldersAccurate,
                    holderChange: pick(
                      holderCounts.tobyHoldersChange24h,
                      holderCounts.tobyHoldersChange7d,
                      holderCounts.tobyHoldersChange30d,
                    ),
                    priceChange: pick(
                      holderCounts.tobyChange24h,
                      holderCounts.tobyChange7d,
                      holderCounts.tobyChange30d,
                    ),
                  },
                  {
                    label: "TABOSHI",
                    color: "text-green-400",
                    mc: holderCounts.taboshiMarketCap,
                    holders: holderCounts.taboshiHolders,
                    holdersAccurate: holderCounts.taboshiHoldersAccurate,
                    holderChange: pick(
                      holderCounts.taboshiHoldersChange24h,
                      holderCounts.taboshiHoldersChange7d,
                      holderCounts.taboshiHoldersChange30d,
                    ),
                    priceChange: pick(
                      holderCounts.taboshiChange24h,
                      holderCounts.taboshiChange7d,
                      holderCounts.taboshiChange30d,
                    ),
                  },
                  {
                    label: "PATIENCE",
                    color: "text-red-400",
                    mc: holderCounts.patienceMarketCap,
                    holders: holderCounts.patienceHolders,
                    holdersAccurate: holderCounts.patienceHoldersAccurate,
                    holderChange: pick(
                      holderCounts.patienceHoldersChange24h,
                      holderCounts.patienceHoldersChange7d,
                      holderCounts.patienceHoldersChange30d,
                    ),
                    priceChange: pick(
                      holderCounts.patienceChange24h,
                      holderCounts.patienceChange7d,
                      holderCounts.patienceChange30d,
                    ),
                  },
                ]

                return (
                  <>
                    <div className="flex justify-end lg:order-last">
                      <span
                        key={statsTimeframe}
                        className="text-[10px] sm:text-xs font-sans font-semibold text-zinc-400 bg-zinc-800/60 rounded px-1.5 py-0.5 tracking-wider animate-in fade-in duration-300"
                      >
                        {tfLabel}
                      </span>
                    </div>
                    {rows.map((row) => {
                      const h = formatHolderChange(row.holderChange)
                      const c = formatChange24h(row.priceChange)
                      return (
                        <div
                          key={row.label}
                          className={`flex items-center justify-between gap-2 text-sm sm:text-base lg:justify-start lg:gap-3 lg:text-base xl:text-lg ${row.color}`}
                        >
                          <span>
                            <strong>{row.label}:</strong> {row.mc} MC
                          </span>
                          {SHOW_HOLDER_COUNTS && row.holders && row.holders !== "—" ? (
                            <span
                              className="text-xs sm:text-sm font-sans text-zinc-300"
                              title={
                                row.holdersAccurate
                                  ? "Current non-zero balance holders (matches Basescan)"
                                  : "Approximate: explorer count includes addresses that have since sold out"
                              }
                            >
                              {row.holdersAccurate ? "" : "~"}
                              {row.holders} holders
                              {h ? (
                                <span className={`ml-1 ${h.positive ? "text-green-400" : "text-red-400"}`}>
                                  {`(${h.text})`}
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                          {c ? (
                            <span
                              className={`text-xs sm:text-sm font-sans ${c.positive ? "text-green-400" : "text-red-400"}`}
                            >
                              {c.text}
                            </span>
                          ) : null}
                        </div>
                      )
                    })}
                  </>
                )
              })()}
            </section>

            {/* Your Will: wallet, profile, points, and claim history in one module. */}
            <section
              aria-label="Your Will"
              className="flex flex-col gap-4 rounded-lg border border-[#3B82F6]/60 bg-[#001F3F]/70 p-4 backdrop-blur-sm sm:p-5 lg:[grid-area:will]"
            >
            <div className="flex flex-col gap-3">
              <div className="text-sm font-serif font-semibold tracking-wide lg:text-base">Test Your Will</div>

              {!wallet.isConnected && privyBridge.enabled ? (
              <PrivyEntry />
            ) : !wallet.isConnected ? (
                <button
                  type="button"
                  onClick={handleEnterSwamp}
                  disabled={wallet.isLoading}
                  className="w-full text-xs text-gray-400 underline-offset-4 hover:text-gray-200 hover:underline disabled:opacity-60"
                >
                  {wallet.isLoading ? "Connecting..." : "Connect a wallet to enter the swamp"}
                </button>
              ) : (
                // Connected wallet display
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span>Network:</span>
                    {isOnBase ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#3B82F6]">
                        Base
                        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden fill="none">
                          <circle cx="8" cy="8" r="7.25" stroke="currentColor" strokeWidth="1.5" />
                          <path d="M4.75 8.25l2.1 2.1 4.4-4.6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    ) : (
                      <span className="text-yellow-400">Wrong Network</span>
                    )}
                  </div>
                  {isOnBase && currentBalances.userAddress && (
                    <>
                      {balanceSource === "coinbase" && coinbaseBalances.ethBalance && (
                        <div className="flex justify-between">
                          <span>ETH Balance:</span>
                          <span className="text-cyan-400">{formatBalance(coinbaseBalances.ethBalance, "ETH")}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>TOBY Balance:</span>
                        <span className={currentBalances.error ? "text-red-400" : "text-blue-400"}>
                          {currentBalances.error
                            ? "Error"
                            : currentBalances.isLoading
                              ? "Loading..."
                              : balanceSource === "coinbase" && coinbaseBalances.tobyBalance
                                ? formatBalance(
                                    coinbaseBalances.tobyBalance.balance,
                                    coinbaseBalances.tobyBalance.symbol,
                                  )
                                : formatBalance(serverBalances.tobyBalance, serverBalances.tobySymbol)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>TABOSHI Balance:</span>
                        <span className={currentBalances.error ? "text-red-400" : "text-green-400"}>
                          {currentBalances.error
                            ? "Error"
                            : currentBalances.isLoading
                              ? "Loading..."
                              : balanceSource === "coinbase" && coinbaseBalances.taboshiBalance
                                ? formatBalance(
                                    coinbaseBalances.taboshiBalance.balance,
                                    coinbaseBalances.taboshiBalance.symbol,
                                  )
                                : formatBalance(serverBalances.taboshiBalance, serverBalances.taboshiSymbol)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>PATIENCE Balance:</span>
                        <span className={currentBalances.error ? "text-red-400" : "text-red-400"}>
                          {currentBalances.error
                            ? "Error"
                            : currentBalances.isLoading
                              ? "Loading..."
                              : balanceSource === "coinbase" && coinbaseBalances.patienceBalance
                                ? formatBalance(
                                    coinbaseBalances.patienceBalance.balance,
                                    coinbaseBalances.patienceBalance.symbol,
                                  )
                                : formatBalance(
                                    serverBalances.patienceBalance || "0",
                                    serverBalances.patienceSymbol || "PATIENCE",
                                  )}
                        </span>
                      </div>
                    </>
                  )}
                  {!isOnBase && (
                    <Button
                      onClick={wallet.switchToBase}
                      className="w-full bg-orange-600 hover:bg-orange-700 text-xs py-1"
                    >
                      Switch to Base Network
                    </Button>
                  )}
                  {privyBridge.enabled && (
                    <div className="flex gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => { void wallet.switchWallet() }}
                        className="min-h-11 flex-1 rounded-lg border border-[#e0b23a]/50 bg-[#06224a]/70 px-3 py-2 text-xs font-semibold text-[#ffe9a8] hover:bg-[#e0b23a]/10"
                      >
                        Switch wallet
                      </button>
                      <button
                        type="button"
                        onClick={handleDisconnectWallet}
                        className="min-h-11 flex-1 rounded-lg border border-[#e0b23a]/30 px-3 py-2 text-xs text-[#c9d6ea] hover:bg-[#e0b23a]/10 hover:text-[#ffe9a8]"
                      >
                        Disconnect
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="h-px w-full bg-[#3B82F6]/30" aria-hidden="true" />

              <div className="flex items-center gap-3">
                {/* Profile Picture - clickable to edit */}
                {(wallet.isConnected || isAuthenticated) && (
                  <button
                    onClick={openEditProfile}
                    className="relative group flex-shrink-0"
                    title="Edit profile"
                  >
                    <img
                      src={savedProfile?.pfpUrl || user?.pfpUrl || wallet.baseAppProfile?.pfpUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${user?.fid || wallet.address}`}
                      alt="Profile"
                      className="w-10 h-10 sm:w-12 sm:h-12 rounded-full object-cover border-2 border-gray-600 group-hover:border-[#3B82F6] transition-colors"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/identicon/svg?seed=${user?.fid || wallet.address}`
                      }}
                    />
                    <div className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                      </svg>
                    </div>
                  </button>
                )}
                
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base sm:text-lg font-serif tracking-wide truncate">
                      Welcome,{" "}
                      <span className="font-semibold">
                        {savedProfile?.displayName ||
                          user?.username ||
                          user?.displayName ||
                          (wallet.isConnected && wallet.baseAppProfile?.username
                            ? `@${wallet.baseAppProfile.username}`
                            : wallet.isConnected && wallet.baseAppProfile?.baseName
                              ? wallet.baseAppProfile.baseName
                              : wallet.isConnected && wallet.address
                                ? `${wallet.address.slice(0, 6)}...${wallet.address.slice(-4)}`
                                : "Toad")}
                      </span>
                      !
                    </h2>
                    {/* Profile source badge */}
                    {savedProfile?.hasCustomProfile && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-green-900/50 text-green-300 rounded-full flex-shrink-0">Custom</span>
                    )}
                    {!savedProfile?.hasCustomProfile && user?.fid && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-[#06224a] text-[#e0b23a] rounded-full flex-shrink-0">FC</span>
                    )}
                    {!savedProfile?.hasCustomProfile && !user?.fid && wallet.baseAppProfile?.baseName && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-blue-900/50 text-blue-300 rounded-full flex-shrink-0">Base</span>
                    )}
                  </div>
                  {(wallet.isConnected || isAuthenticated) && (
                    <button
                      onClick={openEditProfile}
                      className="text-[10px] text-gray-500 hover:text-gray-300 transition-colors"
                    >
                      Tap to edit profile
                    </button>
                  )}
                </div>
              </div>

              {/* Enhanced User Stats with Claims History */}
              <div className="grid grid-cols-2 gap-2 text-xs sm:text-sm lg:text-base">
                <div className={`font-semibold ${wallet.isConnected || isAuthenticated ? "text-green-400" : "text-[#e0b23a]"}`}>
                  Available Points: {!pointsRevealed && (wallet.isConnected || isAuthenticated)
                    ? "?"
                    : userPoints?.availablePoints?.toLocaleString() || (wallet.isConnected || isAuthenticated ? "0" : "Connect to see")}
                </div>
                <div className="text-right">
                  Streak: {userPoints?.streakDays || "0"} days
                </div>
                {(wallet.isConnected || isAuthenticated) && !pointsRevealed && (
                  <div className="col-span-2 text-xs text-yellow-400">
                    Tap Reveal to see your points!
                  </div>
                )}
                {pointsRevealed && userPoints?.availablePoints > 0 && (
                  <div className="col-span-2 text-xs text-amber-400/70 text-center">
                    Weekly reset in {weeklyCountdown}
                  </div>
                )}
              </div>

              {/* Claims History Dropdown */}
              {showClaimsHistory && userPoints?.claimsHistory && (
                <div className="p-3 bg-[#00152b]/80 border border-[#3B82F6]/30 rounded-lg max-h-48 overflow-y-auto">
                  <div className="text-sm font-semibold mb-2">🏆 Elemental Claims History</div>
                  {userPoints.claimsHistory.length === 0 ? (
                    <div className="text-xs text-gray-400">
                      No claims yet. Start earning points to claim elemental tokens!
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {userPoints.claimsHistory
                        .slice(-10)
                        .reverse()
                        .map((claim: ClaimHistoryItem, index: number) => (
                          <div
                            key={index}
                            className="flex justify-between items-center text-xs p-2 bg-gray-800 rounded"
                          >
                            <div className="flex items-center gap-2">
                              <span className="text-lg">{claim.tokenInfo.emoji}</span>
                              <div>
                                <div className="font-medium">
                                  {claim.tokenAmount} {claim.tokenInfo.symbol}
                                </div>
                                <div className="text-gray-400">{new Date(claim.timestamp).toLocaleDateString()}</div>
                              </div>
                            </div>
                            <div className="text-right">
                              <div className={claim.live ? "text-green-400" : "text-yellow-400"}>
                                {claim.live ? "✅ Live" : "⚠️ Sim"}
                              </div>
                              <button
                                onClick={() => handleExternalLink(`https://basescan.org/tx/${claim.transactionHash}`)}
                                className="text-blue-400 hover:text-blue-300 text-xs"
                              >
                                View Tx
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}

            </section>

            {/* Pathways: every destination in one module. Two columns on desktop; banner and dropdowns span both. */}
            <section
              aria-label="Pathways"
              className="grid grid-cols-1 gap-2 rounded-lg border border-[#3B82F6]/60 bg-[#001F3F]/70 p-4 backdrop-blur-sm sm:gap-3 sm:p-5 lg:grid-cols-2 lg:items-start lg:[grid-area:paths]"
            >
                {/* ENHANCED REVEAL BUTTON - With REAL LIVE data indicator */}
                <Button
                  onClick={() => handleReveal()}
                  disabled={isRefreshing}
                  className="w-full metal-gold font-semibold transform hover:scale-[1.02] active:scale-95 disabled:transform-none min-h-11 py-2 sm:py-3 px-2 text-sm sm:text-base"
                >
                  <span className="truncate font-serif tracking-wide">
                    {isRefreshing
                      ? "Refreshing..."
                      : "Reveal"}
                    {wallet.isConnected && isOnBase && !isRefreshing && (
                      <span className="hidden sm:inline text-xs opacity-75">
                        {" • With "}
                        {balanceSource === "coinbase" ? "Coinbase API" : "BaseScan"}
                      </span>
                    )}
                  </span>
                </Button>

                {/* Show Spread Toad Lore in both Farcaster and Coinbase environments */}
                {(isFarcasterEnvironment || isCoinbaseEnvironment || wallet.isConnected) && (
                  <Button
                    onClick={handleShareApp}
                    className="w-full metal-blue transform hover:scale-[1.02] active:scale-95 min-h-11 py-2 sm:py-3 px-2 text-sm sm:text-base"
                  >
                    <span className="truncate font-serif tracking-wide">Spread Toad Lore</span>
                  </Button>
                )}

                {/* ENHANCED CLAIM BUTTON - Multi-token support with weighted claims, NO COUNTDOWN */}
                {shouldShowClaimButton && (
                  <Button
                    onClick={handleClaimLoot}
                    disabled={isClaimingLoot}
                    className="w-full metal-blue transform hover:scale-[1.02] active:scale-95 disabled:transform-none min-h-11 py-2 sm:py-3 px-2 text-sm sm:text-base"
                  >
                    <span className="truncate">
                      {isClaimingLoot
                        ? "ᛟ Casting runes..."
                        : `ᛟ Cast the Runes (~$${tokenValue?.estimatedValueUSD?.toFixed(4) || "0.00"})`}
                    </span>
                  </Button>
                )}

                {canShowAddAppItem && (
                  <Button
                    onClick={() => void requestAddMiniApp({ notificationsOnly: hasAddedApp })}
                    className="w-full metal-gold font-semibold transform hover:scale-[1.02] active:scale-95 min-h-11 py-2 sm:py-3 px-2 text-sm sm:text-base"
                  >
                    <span className="truncate font-serif tracking-wide">
                      {hasAddedApp ? "Enable notifications" : "Add Bushido Toadz"}
                    </span>
                  </Button>
                )}

                <Button
                  onClick={() => navigateToPage("/game")}
                  className="w-full metal-blue transform hover:scale-[1.02] active:scale-95 min-h-11 py-2 sm:py-3 px-2 text-sm sm:text-base"
                >
                    <span className="truncate font-serif tracking-wide">SuperToby</span>
                </Button>

                <Button
                  onClick={() => navigateToPage("/leaderboard")}
                  className="w-full metal-gold font-semibold transform hover:scale-[1.02] active:scale-95 min-h-11 py-2 sm:py-3 px-2 text-sm sm:text-base"
                >
                    <span className="truncate font-serif tracking-wide">Bushid0 Toadz</span>
                </Button>

                <Button
                  onClick={() => navigateToPage("/vault")}
                  className="group relative isolate w-full h-auto overflow-hidden bg-[#001F3F] border border-[#3B82F6] hover:bg-[#001F3F] text-white transition-all duration-200 transform hover:scale-[1.02] active:scale-95 py-2.5 sm:py-3 px-2 text-sm sm:text-base lg:col-span-2 lg:py-4"
                >
                  <img
                    src="/images/tobyworld-island.png"
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 -z-10 h-full w-full object-cover object-[center_40%] scale-105 transition-transform duration-500 group-hover:scale-110"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 -z-10 bg-[#001F3F]/35 transition-colors duration-300 group-hover:bg-[#001F3F]/20"
                  />
                  <TobyWorldWordmark
                    subtitle="Shinsei Fukashin"
                    className="[text-shadow:0_1px_2px_rgba(0,0,0,0.85),0_0_14px_rgba(0,0,0,0.6)] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                  />
                </Button>

                {/* Study This Dropdown */}
                <div className="dropdown-container">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setShowCommunityDropdown(!showCommunityDropdown)
                      setShowMerchDropdown(false)
                    }}
                    className="w-full metal-blue min-h-11 py-2 sm:py-3 px-4 rounded-md flex items-center justify-center gap-2 text-sm sm:text-base font-medium"
                  >
                    <span className="font-serif tracking-wide">$tudy</span>
                    <svg
                      className={`w-4 h-4 transition-transform duration-200 ${showCommunityDropdown ? "rotate-180" : ""}`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {showCommunityDropdown && (
                    <div className="mt-2 bg-gray-800/90 border border-gray-600 rounded-lg shadow-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://tobyworld.app")
                          setTimeout(() => setShowCommunityDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2 font-semibold"
                      >
                        tobyworld.app
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://x.com/toadgod1017")
                          setTimeout(() => setShowCommunityDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2 border-t border-gray-700"
                      >
                        @toadgod1017
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://x.com/Tobyonbase")
                          setTimeout(() => setShowCommunityDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2 border-t border-gray-700"
                      >
                        @Tobyonbase
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://x.com/ahushbeforedawn")
                          setTimeout(() => setShowCommunityDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2 border-t border-gray-700"
                      >
                        @ahushbeforedawn
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://x.com/sat0ai")
                          setTimeout(() => setShowCommunityDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2 border-t border-gray-700"
                      >
                        @sat0ai
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://warpcast.com/~/channel/toby")
                          setTimeout(() => setShowCommunityDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2 border-t border-gray-700"
                      >
                        /toby Channel
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://t.me/toadgang")
                          setTimeout(() => setShowCommunityDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2 border-t border-gray-700"
                      >
                        ToadGang Telegram
                      </button>
                    </div>
                  )}
                </div>

                {/* Toad Merch Dropdown */}
                <div className="dropdown-container">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setShowMerchDropdown(!showMerchDropdown)
                      setShowCommunityDropdown(false)
                    }}
                    className="w-full metal-blue min-h-11 py-2 sm:py-3 px-4 rounded-md flex items-center justify-center gap-2 text-sm sm:text-base font-medium"
                  >
                    <span className="font-serif tracking-wide">Toad Merch</span>
                    <svg
                      className={`w-4 h-4 transition-transform duration-200 ${showMerchDropdown ? "rotate-180" : ""}`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {showMerchDropdown && (
                    <div className="mt-2 bg-gray-800/90 border border-gray-600 rounded-lg shadow-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://slice.so/store/2223?ref=0xAF3Ef1251132c81decA221561B8E07C78Fe4A146")
                          setTimeout(() => setShowMerchDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2"
                      >
                        toadgang.box
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://tobyswag.com")
                          setTimeout(() => setShowMerchDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2 border-t border-gray-700"
                      >
                        tobyswag.com
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleExternalLink("https://www.etsy.com/shop/uttdesigns/?etsrc=sdt")
                          setTimeout(() => setShowMerchDropdown(false), 100)
                        }}
                        className="w-full text-left px-4 py-3 text-white hover:bg-gray-700 transition-colors text-sm flex items-center gap-2 border-t border-gray-700"
                      >
                        Yellon Store
                      </button>
                    </div>
                  )}
                </div>
            </section>

              {status && (
                <div
                  className={`text-xs sm:text-sm text-center transition-colors duration-200 [text-shadow:0_1px_6px_rgba(0,0,0,0.9)] lg:[grid-area:status] ${
                    status.includes("Error") || status.includes("Failed") || status.includes("❌")
                      ? "text-red-400"
                      : status.includes("success") ||
                          status.includes("Connected") ||
                          status.includes("claimed") ||
                          status.includes("Points earned") ||
                          status.includes("Cast shared") ||
                          status.includes("REAL LIVE Data Verified") ||
                          status.includes("REAL LIVE Data") ||
                          status.includes("✅")
                        ? "text-green-400"
                        : status.includes("🔄")
                          ? "text-yellow-400"
                          : "text-blue-400"
                  }`}
                >
                  {status}
                </div>
              )}

            {/* Enhanced Confirmation Modal - Multi-token with weighted value, NO COUNTDOWN */}
            {showConfirmClaim && tokenValue && (() => {
              const pts = Number(userPoints?.availablePoints) || 0
              const stdUsd = targetUsdForPoints("TOBY", pts)
              const bushUsd = targetUsdForPoints("BUSHID0TOADZ7", pts)
              return (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
                <div className="divine-panel w-full max-w-sm rounded-xl p-6 text-center">
                  <p className="text-[10px] uppercase tracking-[0.35em] text-[#e0b23a]/70">ᛟ elemental claim</p>
                  <h3 className="mt-1 font-serif text-xl font-bold tracking-wide text-[#e0b23a]">Cast the Elemental Runes</h3>
                  <div className="mx-auto my-4 h-px w-24 bg-gradient-to-r from-transparent via-[#e0b23a]/70 to-transparent" />
                  <p className="text-sm text-blue-50">
                    Spend <strong className="text-[#ffe9a8]">{pts.toLocaleString("en-US")} points</strong> to draw one elemental token.
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                    {[
                      ["TOBY", "🟦", stdUsd],
                      ["TABOSHI", "🍃", stdUsd],
                      ["PATIENCE", "🔺", stdUsd],
                      ["BUSHID0TOADZ7", "🌀", bushUsd],
                    ].map(([sym, em, usd]) => (
                      <div key={sym as string} className="rounded-md border border-[#e0b23a]/25 bg-[#000d1a]/70 px-2 py-2">
                        <div className="font-medium tracking-wide text-blue-50">
                          <span className="mr-1">{em as string}</span>
                          {sym as string}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#e0b23a]">≈ {formatUsd(usd as number)}</div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-[11px] leading-relaxed text-blue-200/70">
                    Each token has an equal 1-in-4 chance (only tokens in stock can be drawn). The amount is sized at the live
                    DexScreener price when the runes are cast, and sent straight to your wallet.
                  </p>
                  <div className="mt-5 flex gap-3">
                    <Button
                      onClick={() => setShowConfirmClaim(false)}
                      className="flex-1 border border-[#e0b23a]/30 bg-transparent text-blue-100 hover:bg-white/5"
                    >
                      Cancel
                    </Button>
                    <Button onClick={confirmClaimLoot} className="divine-cta flex-1 font-serif tracking-wide">
                      ᛟ Cast the Runes
                    </Button>
                  </div>
                </div>
              </div>
              )
            })()}

      {!privyBridge.enabled && <WalletPicker
        open={showWalletPicker}
        onOpenChange={setShowWalletPicker}
        options={wallet.walletOptions}
        current={
          wallet.isConnected
            ? { ...(readActiveWallet() ?? { method: wallet.walletType ?? "" }), address: wallet.address, name: wallet.walletName }
            : null
        }
        onDisconnect={handleDisconnectWallet}
        title={wallet.isConnected ? "Switch wallet" : "Enter the Swamp"}
        onSelect={(option, address, fresh) => handleConnectWallet(option, wallet.isConnected, address, fresh)}
      />}

      {/* Edit Profile Modal */}
      {showEditProfile && (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="bg-gray-900 border border-gray-600 rounded-xl p-6 w-full max-w-sm">
        <h2 className="text-lg font-bold text-white mb-2">Edit Your Profile</h2>
        
        {/* Profile source indicator */}
        <div className="mb-4 text-xs">
          {user?.fid ? (
            <span className="inline-flex items-center gap-1 px-2 py-1 bg-[#06224a] border border-[#e0b23a]/30 rounded-full text-[#e0b23a]">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>
              Farcaster: @{user.username || user.displayName}
            </span>
          ) : wallet.baseAppProfile?.username || wallet.baseAppProfile?.baseName ? (
            <span className="inline-flex items-center gap-1 px-2 py-1 bg-blue-900/50 border border-blue-500/30 rounded-full text-blue-300">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="10"/></svg>
              Base: {wallet.baseAppProfile.baseName || wallet.baseAppProfile.username}
            </span>
          ) : wallet.isConnected ? (
            <span className="inline-flex items-center gap-1 px-2 py-1 bg-gray-700/50 border border-gray-500/30 rounded-full text-gray-300">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><path d="M21 18v1c0 1.1-.9 2-2 2H5c-1.11 0-2-.9-2-2V5c0-1.1.89-2 2-2h14c1.1 0 2 .9 2 2v1h-9c-1.11 0-2 .9-2 2v8c0 1.1.89 2 2 2h9zm-9-2h10V8H12v8zm4-2.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/></svg>
              Wallet: {wallet.address?.slice(0, 6)}...{wallet.address?.slice(-4)}
            </span>
          ) : null}
        </div>

        {/* Info text for Farcaster users */}
        {user?.fid && (
          <p className="text-xs text-gray-400 mb-3">
            Your Farcaster profile is synced. You can set a custom display name for this app.
          </p>
        )}

        <label className="block text-xs text-gray-400 mb-1">Display Name</label>
        <input
          type="text"
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          placeholder={user?.username || wallet.baseAppProfile?.username || "Enter your name"}
          maxLength={50}
          className="w-full bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-[#3B82F6] mb-4"
        />

        <label className="block text-xs text-gray-400 mb-1">Profile Picture</label>
        <div className="flex gap-2 mb-2">
          <input
            type="url"
            value={editPfpUrl}
            onChange={(e) => setEditPfpUrl(e.target.value)}
            placeholder="Paste image URL or upload below"
            className="flex-1 bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-[#3B82F6] text-sm"
          />
        </div>
        <label className="block w-full cursor-pointer mb-2">
          <div className={`flex items-center justify-center gap-2 bg-gray-800 border border-dashed border-gray-500 rounded-lg px-3 py-2.5 text-sm hover:border-[#3B82F6] hover:bg-gray-750 transition-colors ${isUploadingPfp ? "opacity-50 pointer-events-none" : ""}`}>
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
            <span className="text-gray-400">{isUploadingPfp ? "Uploading..." : "Upload from photos"}</span>
          </div>
          <input
            type="file"
            accept="image/*"
            onChange={handlePfpUpload}
            className="hidden"
            disabled={isUploadingPfp}
          />
        </label>

        {/* Preview */}
        <div className="flex items-center gap-3 mb-4 mt-2">
          <img
            src={editPfpUrl || user?.pfpUrl || wallet.baseAppProfile?.pfpUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${user?.fid || wallet.address}`}
            alt="Preview"
            className="w-12 h-12 rounded-full object-cover border-2 border-gray-600"
            onError={(e) => {
              (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/identicon/svg?seed=${user?.fid || wallet.address}`
            }}
          />
          <div>
            <span className="text-sm text-white font-medium">{editName || user?.displayName || "Your Name"}</span>
            <p className="text-xs text-gray-500">Preview</p>
          </div>
        </div>

        {profileSaveMsg && (
          <p className={`text-xs mb-3 ${profileSaveMsg.includes("Error") || profileSaveMsg.includes("Failed") || profileSaveMsg.includes("error") ? "text-red-400" : "text-green-400"}`}>
            {profileSaveMsg}
          </p>
        )}

        <div className="flex gap-2">
          <Button
            onClick={handleSaveProfile}
            disabled={isSavingProfile || !editName.trim()}
            className="flex-1 bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50"
          >
            {isSavingProfile ? "Saving..." : "Save Profile"}
          </Button>
          <Button
            onClick={() => { setShowEditProfile(false); setProfileSaveMsg("") }}
            variant="outline"
            className="flex-1 border-gray-600 text-gray-300 hover:bg-gray-800"
          >
            Cancel
          </Button>
        </div>
      </div>
    </div>
  )}

  {/* Enhanced Claim Success Modal - Multi-token with Live indicator, NO COUNTDOWN */}
  {showLootModal && claimedLoot && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
                <div className="divine-panel w-full max-w-sm rounded-xl p-6 text-center">
                  <p className="text-[10px] uppercase tracking-[0.35em] text-[#e0b23a]/70">ᛟ claim complete</p>
                  <h3 className="mt-1 font-serif text-xl font-bold tracking-wide text-[#e0b23a]">The Runes Have Spoken</h3>

                  <TokenClaimReveal
                    symbol={claimedLoot.tokenInfo.symbol}
                    amount={claimedLoot.tokens}
                    usdValue={claimedLoot.estimatedValueUSD}
                  />

                  <dl className="mt-4 space-y-1.5 rounded-md border border-[#e0b23a]/20 bg-[#000d1a]/60 px-3 py-2.5 text-left text-xs">
                    {claimedLoot.recipientAddress && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-blue-200/70">Sent to</dt>
                        <dd className="font-mono text-blue-50" title={claimedLoot.recipientAddress}>
                          {claimedLoot.recipientAddress.slice(0, 6)}…{claimedLoot.recipientAddress.slice(-4)}
                        </dd>
                      </div>
                    )}
                    {claimedLoot.pointsUsed ? (
                      <div className="flex justify-between gap-3">
                        <dt className="text-blue-200/70">Points spent</dt>
                        <dd className="text-blue-50">{Number(claimedLoot.pointsUsed).toLocaleString("en-US")}</dd>
                      </div>
                    ) : null}
                    {claimedLoot.transactionHash && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-blue-200/70">Transaction</dt>
                        <dd className="font-mono text-blue-50">
                          {claimedLoot.transactionHash.slice(0, 6)}…{claimedLoot.transactionHash.slice(-4)}
                        </dd>
                      </div>
                    )}
                    {!claimedLoot.live && <p className="pt-1 text-[11px] text-amber-300">Simulation only — no tokens were sent.</p>}
                  </dl>

                  <div className="mt-4 space-y-2">
                    {claimedLoot.baseScanUrl && (
                      <Button
                        onClick={() => handleExternalLink(claimedLoot.baseScanUrl)}
                        className="w-full border border-[#e0b23a]/40 bg-[#06224a] text-xs text-blue-50 hover:bg-[#0a2d5e]"
                      >
                        View transaction on BaseScan
                      </Button>
                    )}

                    {user?.fid ? (
                      !hasSharedClaim ? (
                        <Button onClick={shareClaimForPoints} disabled={sharingClaim} className="divine-cta w-full font-serif tracking-wide">
                          {sharingClaim ? "Sharing..." : "Share your claim · +75 points"}
                        </Button>
                      ) : (
                        <p className="py-1 text-xs text-[#e0b23a]">+75 points earned for sharing — once per day.</p>
                      )
                    ) : (
                      <Button onClick={shareClaimForPoints} disabled={sharingClaim} className="divine-cta w-full font-serif tracking-wide">
                        {sharingClaim ? "Sharing..." : "Share your claim"}
                      </Button>
                    )}

                    {canShowAddAppItem && !hasAddedApp && (
                      <Button
                        onClick={() => void requestAddMiniApp()}
                        className="w-full border border-[#e0b23a]/50 bg-transparent text-xs text-[#ffe9a8] hover:bg-[#e0b23a]/10"
                      >
                        Add Bushido Toadz & enable daily reminders
                      </Button>
                    )}

                    <Button
                      onClick={() => {
                        setShowLootModal(false)
                        setClaimedLoot(null)
                        setHasSharedClaim(false)
                        setSharingClaim(false)
                      }}
                      className="w-full bg-transparent text-blue-200 hover:bg-white/5"
                    >
                      Close
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        <FanNote className="absolute inset-x-0 bottom-0" />
        </div>
        <XHandleLink />
        
        {/* Notification Share Modal */}
<NotificationShareModal
  isOpen={showNotificationShare}
  onClose={() => {
    clearNotifShareIntent()
    setShowNotificationShare(false)
  }}
  seed={notificationShareSeed}
  inMiniApp={!!sdk && isSDKReady && isMiniAppEnvironment}
  onCast={async (text, embeds) => {
    if (!sdk?.actions?.composeCast) return false
    await sdk.actions.composeCast({ text, embeds: embeds as [string] })
    return true
  }}
  />
      </SafeAreaWrapper>
    </MobileOptimizedWrapper>
  )
}
