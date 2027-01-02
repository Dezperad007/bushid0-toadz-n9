"use client"

import { useEffect, useState, useCallback, useRef, type SVGProps } from "react"
import { Button } from "@/components/ui/button"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { useQuickAuth } from "@/hooks/use-quick-auth"
import { useAppWallet } from "@/components/wallet/app-wallet-provider"
import { authFetch } from "@/lib/auth-fetch"
import { ensureWalletSession, waitForWalletSession } from "@/lib/siwe-message"
import { markPointsDirty } from "@/lib/points-sync"
import { getSigningProvider } from "@/lib/wallet-tx"
import { FanNote } from "@/components/fan-note"
import { SafeAreaWrapper } from "@/components/safe-area-wrapper"
import { ControllerIcon, DropletIcon } from "@/components/leaderboard-icons"
import { GAME_PLAY_RULE_LINES } from "@/lib/game-play-policy"
import { setGamePlaying } from "@/lib/game-play-presence"
import {
  REMIX_EMBED_URL,
  acceptRunScoreReport,
  createRunScoreGate,
  isRemixMessageOrigin,
  isRemixReadyMessage,
  mergePendingScore,
  parseRemixScoreMessage,
  resetRunScoreGate,
  remixGameInfoMessage,
  remixPlayAgainMessage,
} from "@/lib/remix-game-bridge"
import Link from "next/link"
import { CycleBanner } from "@/components/cycle-banner"

const PREVIEW_POSTER = "/images/supertoby-toadgods-lore-poster-20261224.jpg"
const PREVIEW_TRAILER = "/video/supertoby-toadgods-lore-trailer-20261224.mp4"

interface GameStats {
  score: number
  highScore: number
  gamesPlayed: number
  totalPlayTime: number
  totalPlaySeconds: number
  treasuresCollected: number
  averageScore: number
}

interface RewardState {
  pointsEarnedToday: number
  pointsRemainingToday: number
  gamesToday: number
  gamesRemainingToday: number
  dailyPointsCap: number
}

const EMPTY_STATS: GameStats = {
  score: 0,
  highScore: 0,
  gamesPlayed: 0,
  totalPlayTime: 0,
  totalPlaySeconds: 0,
  treasuresCollected: 0,
  averageScore: 0,
}

function formatPlayTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds || 0))
  if (s < 60) return `${s}s`
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h > 0) return `${h}h ${m}m`
  const secs = s % 60
  return `${m}m ${secs}s`
}

function GoldIcon({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  )
}

function TrophyIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <GoldIcon {...props}>
      <path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" />
      <path d="M8 6H5.5A2.5 2.5 0 0 0 8 9.5" />
      <path d="M16 6h2.5A2.5 2.5 0 0 1 16 9.5" />
      <path d="M12 13v3" />
      <path d="M9 20h6" />
      <path d="M10 16h4v4h-4z" />
    </GoldIcon>
  )
}

function GemIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <GoldIcon {...props}>
      <path d="M7 4h10l4 6-9 10L3 10l4-6Z" />
      <path d="M3 10h18" />
      <path d="M12 20 8.5 10 12 4l3.5 6L12 20Z" />
    </GoldIcon>
  )
}

function ClockIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <GoldIcon {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4.5l3 1.5" />
    </GoldIcon>
  )
}

function StarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <GoldIcon {...props}>
      <path d="m12 3.5 2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 15.8 7.2 18.4l.9-5.4L4.2 9.2l5.4-.8L12 3.5Z" />
    </GoldIcon>
  )
}

function BoltIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <GoldIcon {...props}>
      <path d="M13 3 5.5 13.5H12L11 21l7.5-10.5H12L13 3Z" />
    </GoldIcon>
  )
}

export default function GamePage() {
  const { sdk, isReady } = useFarcasterSDK()
  const { user, isAuthenticated, isLoading: authLoading } = useQuickAuth(sdk)
  const wallet = useAppWallet()

  // sdk.context can name a Farcaster user before Quick Auth succeeds. Points
  // APIs only accept a verified login, so an unverified FID must not skip wallet sign-in.
  const userFid = isAuthenticated && user?.fid ? user.fid : null
  const signedIn = !!(userFid || wallet.address)
  const identityLoading = authLoading || wallet.isLoading || !wallet.isHydrated

  const [gameStats, setGameStats] = useState<GameStats>(EMPTY_STATS)
  const [rewards, setRewards] = useState<RewardState | null>(null)
  const [availablePoints, setAvailablePoints] = useState<number | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isPlaying, setIsPlaying] = useState(false)
  const [sessionStartTime, setSessionStartTime] = useState<number | null>(null)
  const [showGame, setShowGame] = useState(false)
  const [sessionSaved, setSessionSaved] = useState(false)
  const [lastReceivedScore, setLastReceivedScore] = useState<number | null>(null)
  const [lastPointsEarned, setLastPointsEarned] = useState<number | null>(null)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const pendingScoreRef = useRef<{ score: number; treasures: number } | null>(null)
  const savedPlaySecondsRef = useRef(0)
  const sessionIdRef = useRef<string | null>(null)
  const sessionTokenRef = useRef<string | null>(null)
  const previewVideoRef = useRef<HTMLVideoElement | null>(null)
  const gameFrameRef = useRef<HTMLIFrameElement | null>(null)
  const [previewVideoFailed, setPreviewVideoFailed] = useState(false)
  const [gameFrameUrl, setGameFrameUrl] = useState<string | null>(null)
  const [awaitingPlayAgain, setAwaitingPlayAgain] = useState(false)
  const [walletSessionReady, setWalletSessionReady] = useState(false)
  const sessionStartingRef = useRef(false)
  const runScoreGateRef = useRef(createRunScoreGate())
  const scoreSubmitTimerRef = useRef<number | null>(null)
  const submitAcceptedScoreRef = useRef<() => void>(() => {})

  const rememberPendingScore = useCallback((score: number, treasures: number) => {
    pendingScoreRef.current = mergePendingScore(pendingScoreRef.current, { score, treasures })
  }, [])

  const flushAcceptedScore = useCallback(() => {
    if (scoreSubmitTimerRef.current === null) return
    window.clearTimeout(scoreSubmitTimerRef.current)
    scoreSubmitTimerRef.current = null
    submitAcceptedScoreRef.current()
  }, [])

  const resetRunScoreGuard = useCallback(() => {
    flushAcceptedScore()
    resetRunScoreGate(runScoreGateRef.current)
  }, [flushAcceptedScore])

  const ensureGameSession = useCallback(async (prompt: boolean) => {
    if (userFid || !wallet.address) return true
    if (await waitForWalletSession(wallet.address)) {
      setWalletSessionReady(true)
      return true
    }
    // A signature sheet in the middle of a run would cover the game. Ask only
    // before play starts, or after the run has ended.
    if (!prompt) return false
    const provider = await getSigningProvider(sdk)
    if (!provider) return false
    try {
      await ensureWalletSession(provider as any, wallet.address)
      setWalletSessionReady(true)
      return true
    } catch (error) {
      console.warn("[game] wallet sign-in failed:", error)
      setStatusNote("Sign in with your wallet to save this run and earn points.")
      return false
    }
  }, [userFid, wallet.address, sdk])

  const fetchGameStats = useCallback(async () => {
    if (!userFid && !wallet.address) {
      setIsLoading(false)
      return
    }

    try {
      if (!userFid && wallet.address && !(await waitForWalletSession(wallet.address))) {
        setIsLoading(false)
        return
      }
      if (!userFid && wallet.address) setWalletSessionReady(true)
      const response = await authFetch(sdk, "/api/game-stats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "get" }),
      })

      if (response.ok) {
        const data = await response.json()
        if (data.success) {
          setGameStats(data.stats)
          if (data.rewards) setRewards(data.rewards)
          if (data.points) setAvailablePoints(data.points.availablePoints ?? 0)
        }
      }
    } catch (error) {
      console.error("Failed to fetch game stats:", error)
    } finally {
      setIsLoading(false)
    }
  }, [userFid, wallet.address, sdk])

  const startPlaySession = useCallback(async () => {
    if (!userFid && !wallet.address) {
      sessionIdRef.current = null
      setStatusNote("Connect a wallet to save scores, earn points, and count games on the leaderboard.")
      return
    }
    if (sessionStartingRef.current) return
    sessionStartingRef.current = true
    try {
      if (!(await ensureGameSession(true))) {
        sessionIdRef.current = null
        return
      }
      const response = await authFetch(sdk, "/api/game-stats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      })
      const data = await response.json().catch(() => null)
      if (response.ok && data?.sessionId) {
        sessionIdRef.current = data.sessionId
        sessionTokenRef.current = typeof data.sessionToken === "string" ? data.sessionToken : null
        setStatusNote(null)
      } else {
        sessionIdRef.current = null
        sessionTokenRef.current = null
        setStatusNote(data?.error || "Could not start a scored session. You can still play.")
      }
    } catch {
      sessionIdRef.current = null
      sessionTokenRef.current = null
      setStatusNote("Could not start a scored session. You can still play.")
    } finally {
      sessionStartingRef.current = false
    }
  }, [userFid, wallet.address, sdk, ensureGameSession])

  const updateGameStats = useCallback(
    async (gameData: { score?: number; playTime?: number; playSeconds?: number; treasures?: number }) => {
      if (!userFid && !wallet.address) return null

      try {
        if (!(await ensureGameSession(!showGame))) {
          if (Number.isFinite(gameData.score)) rememberPendingScore(Number(gameData.score), Number(gameData.treasures) || 0)
          return null
        }
        const response = await authFetch(sdk, "/api/game-stats", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update",
            sessionToken: sessionTokenRef.current,
            gameData: { ...gameData, sessionId: sessionIdRef.current },
          }),
        })
        const data = await response.json().catch(() => null)
        if (response.ok) {
          if (typeof data?.pointsEarned === "number") setLastPointsEarned(data.pointsEarned)
          if (data?.recorded) {
            sessionTokenRef.current = null
            markPointsDirty()
          }
          if (data?.rewards) setRewards(data.rewards)
          if (data?.message && data.recorded === false) setStatusNote(data.message)
          fetchGameStats()
          return data
        }
        if (data?.error) setStatusNote(data.error)
        return data
      } catch (error) {
        console.error("Failed to update game stats:", error)
        return null
      }
    },
    [userFid, wallet.address, fetchGameStats, sdk, ensureGameSession, showGame, rememberPendingScore],
  )

  const beginPlay = useCallback(async () => {
    // Wallet and Farcaster identity can still be hydrating on first paint,
    // especially in Coinbase Wallet, Base, and the installed app. Starting
    // before that finishes opens an unsigned run that cannot save a score.
    if (identityLoading) {
      setStatusNote("Checking sign-in. Tap Play again in a moment.")
      return
    }
    // Ask for the wallet signature before the game frame opens, so the prompt
    // cannot cover a run that is already in progress.
    if (!userFid && wallet.address && !(await ensureGameSession(true))) return
    resetRunScoreGuard()
    setShowGame(true)
    setLastReceivedScore(null)
    setLastPointsEarned(null)
    setAwaitingPlayAgain(false)
    await startPlaySession()
  }, [startPlaySession, ensureGameSession, userFid, wallet.address, identityLoading, resetRunScoreGuard])

  useEffect(() => {
    if (showGame && !sessionStartTime) {
      setSessionStartTime(Date.now())
      setIsPlaying(true)
      setSessionSaved(false)
      savedPlaySecondsRef.current = 0
    }
  }, [showGame, sessionStartTime])

  useEffect(() => {
    if (!showGame || !sessionStartTime) return

    const interval = setInterval(() => {
      const elapsedSeconds = Math.floor((Date.now() - sessionStartTime) / 1000)
      const delta = elapsedSeconds - savedPlaySecondsRef.current
      if (delta > 0) {
        savedPlaySecondsRef.current = elapsedSeconds
        updateGameStats({ playSeconds: delta })
      }
    }, 15000)

    return () => clearInterval(interval)
  }, [showGame, sessionStartTime, updateGameStats])

  const endSession = useCallback(() => {
    if (!sessionStartTime || sessionSaved) {
      setShowGame(false)
      setIsPlaying(false)
      setSessionStartTime(null)
      return
    }

    const elapsedSeconds = Math.floor((Date.now() - sessionStartTime) / 1000)
    const delta = Math.max(0, elapsedSeconds - savedPlaySecondsRef.current)
    if (delta > 0) {
      savedPlaySecondsRef.current = elapsedSeconds
      updateGameStats({ playSeconds: delta })
    }
    setSessionSaved(true)
    setIsPlaying(false)
    setShowGame(false)
    setSessionStartTime(null)
    resetRunScoreGuard()
    fetchGameStats()
  }, [sessionStartTime, sessionSaved, updateGameStats, fetchGameStats, resetRunScoreGuard])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "hidden" && sessionStartTime && !sessionSaved) {
        const elapsedSeconds = Math.floor((Date.now() - sessionStartTime) / 1000)
        const delta = Math.max(0, elapsedSeconds - savedPlaySecondsRef.current)
        if (delta <= 0) return
        savedPlaySecondsRef.current = elapsedSeconds
        void authFetch(sdk, "/api/game-stats", {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "update", gameData: { playSeconds: delta } }),
        }).catch(() => {})
      }
    }

    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [sessionStartTime, sessionSaved, sdk])

  useEffect(() => {
    const handleGameMessage = (event: MessageEvent) => {
      if (!isRemixMessageOrigin(event.origin)) return

      if (isRemixReadyMessage(event.data)) {
        const frame = gameFrameRef.current?.contentWindow
        if (frame) frame.postMessage(remixGameInfoMessage(), event.origin)
        return
      }

      const parsed = parseRemixScoreMessage(event.data)
      if (!parsed) return

      const decision = acceptRunScoreReport(runScoreGateRef.current, parsed)
      const score = decision.report.score
      const treasures = decision.report.treasures
      setLastReceivedScore(score)
      setAwaitingPlayAgain(true)

      // The republished game posts supertoby_score and game_over back to back.
      // The second message is the same run: keep any treasure count, and do not
      // submit again or replace a successful save note with a 409.
      if (decision.duplicate) {
        if (pendingScoreRef.current) rememberPendingScore(score, treasures)
        return
      }

      submitAcceptedScoreRef.current = () => {
        const report = runScoreGateRef.current.report
        if (!report) return
        if (!userFid && !wallet.address) {
          rememberPendingScore(report.score, report.treasures)
          setStatusNote("Connect a wallet to save this score and earn points.")
          return
        }
        void updateGameStats({ score: report.score, treasures: report.treasures }).then((data) => {
          if (data?.recorded) {
            setStatusNote(
              data.pointsEarned > 0
                ? `Run saved. +${data.pointsEarned} points toward the leaderboard and claims.`
                : "Run saved. Daily game-point cap reached, so this score still counts on Games Played.",
            )
            // Play Again starts another Remix run in the same frame. Open a fresh
            // server session so that next score can credit too.
            void startPlaySession()
          }
        })
      }
      if (scoreSubmitTimerRef.current !== null) window.clearTimeout(scoreSubmitTimerRef.current)
      scoreSubmitTimerRef.current = window.setTimeout(() => {
        scoreSubmitTimerRef.current = null
        submitAcceptedScoreRef.current()
      }, 250)
    }

    window.addEventListener("message", handleGameMessage)
    return () => window.removeEventListener("message", handleGameMessage)
  }, [updateGameStats, userFid, wallet.address, startPlaySession, rememberPendingScore])

  useEffect(() => {
    let cancelled = false
    void fetch("/api/super-toby-frame")
      .then((response) => response.json())
      .then((data) => {
        if (cancelled) return
        if (typeof data?.frameUrl === "string") setGameFrameUrl(data.frameUrl)
        else {
          setGameFrameUrl(REMIX_EMBED_URL)
          setStatusNote("Playing through the Remix embed. Finished scores may not save until the game frame loads.")
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGameFrameUrl(REMIX_EMBED_URL)
          setStatusNote("Playing through the Remix embed. Finished scores may not save until the game frame loads.")
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!showGame || identityLoading || sessionIdRef.current || sessionStartingRef.current) return
    if (!userFid && !wallet.address) return
    void startPlaySession()
  }, [showGame, identityLoading, userFid, wallet.address, startPlaySession])

  useEffect(() => {
    if (!(userFid || wallet.address) || !pendingScoreRef.current) return
    const pending = pendingScoreRef.current
    pendingScoreRef.current = null
    void (async () => {
      if (!userFid && wallet.address && !(await ensureGameSession(true))) {
        pendingScoreRef.current = pending
        return
      }
      if (!sessionIdRef.current) await startPlaySession()
      const data = await updateGameStats(pending)
      if (data?.recorded) {
        setAwaitingPlayAgain(true)
        setStatusNote(
          data.pointsEarned > 0
            ? `Run saved. +${data.pointsEarned} points toward the leaderboard and claims.`
            : "Run saved. Daily game-point cap reached, so this score still counts on Games Played.",
        )
        void startPlaySession()
      } else if (!data) {
        pendingScoreRef.current = pending
      }
    })()
  }, [userFid, wallet.address, updateGameStats, ensureGameSession, startPlaySession])

  useEffect(() => {
    if (isReady) {
      fetchGameStats()
    }
  }, [isReady, fetchGameStats])

  useEffect(() => {
    if (userFid) {
      setWalletSessionReady(true)
      return
    }
    if (!wallet.address) {
      setWalletSessionReady(false)
      return
    }
    let cancelled = false
    void waitForWalletSession(wallet.address).then((ready) => {
      if (!cancelled) setWalletSessionReady(ready)
    })
    return () => {
      cancelled = true
    }
  }, [userFid, wallet.address])

  useEffect(() => {
    setGamePlaying(showGame)
    return () => setGamePlaying(false)
  }, [showGame])

  useEffect(() => {
    if (showGame || previewVideoFailed) return
    const video = previewVideoRef.current
    if (!video) return
    video.muted = true
    const play = video.play()
    if (play) play.catch(() => setPreviewVideoFailed(true))
  }, [showGame, previewVideoFailed])

  const statTiles = [
    { label: "High Score", value: gameStats.highScore.toLocaleString(), icon: TrophyIcon },
    { label: "Games Played", value: gameStats.gamesPlayed.toLocaleString(), icon: ControllerIcon },
    { label: "Treasures", value: gameStats.treasuresCollected.toLocaleString(), icon: GemIcon },
    { label: "Avg Score", value: Math.round(gameStats.averageScore).toLocaleString(), icon: StarIcon },
    { label: "Play Time", value: formatPlayTime(gameStats.totalPlaySeconds), icon: ClockIcon },
    { label: "Total Score", value: gameStats.score.toLocaleString(), icon: BoltIcon },
  ]

  return (
    <SafeAreaWrapper>
      <main className="agent-clearance min-h-dvh overflow-x-hidden bg-[radial-gradient(ellipse_at_top,#0a2a52_0%,#001126_45%,#000d1a_100%)] px-3 pb-8 pt-28 text-white min-[481px]:pt-20 sm:px-5">
        <div className="mx-auto max-w-5xl space-y-5">
          <header className="flex items-start justify-between gap-3 pr-24 sm:pr-36">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.3em] text-[#e0b23a]">super toby</p>
              <h1 className="font-serif text-2xl font-bold tracking-wide text-balance sm:text-4xl">
                SuperToby Adventure
              </h1>
              {!showGame && (
                <p className="mt-1 text-sm text-sky-100/70 text-pretty">
                  Jump, collect treasures, and turn finished runs into leaderboard points and claimable points.
                </p>
              )}
            </div>
          </header>

          {!showGame && <CycleBanner href="/leaderboard?tab=cycle" />}

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)] lg:items-start">
            <section className="space-y-3">
              {showGame && (
                <div className="flex gap-2">
                  <Button
                    onClick={endSession}
                    className="metal-blue min-h-11 flex-1 font-semibold"
                  >
                    End run
                  </Button>
                  <div className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-[#e0b23a]/40 bg-[#e0b23a]/10 px-3 text-sm font-semibold text-[#e0b23a]">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[#e0b23a]" />
                    Game active
                  </div>
                </div>
              )}
              <div className="mx-auto w-full max-w-[420px] overflow-hidden rounded-2xl border border-[#e0b23a]/35 bg-[#001F3F] shadow-[0_0_32px_rgba(224,178,58,0.12)]">
                {!showGame ? (
                  <button
                    type="button"
                    onClick={() => void beginPlay()}
                    aria-label="Play SuperToby"
                    className="group relative block w-full cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#e0b23a]/60"
                  >
                    <div className="relative aspect-[2/3] w-full max-h-[min(72dvh,640px)]">
                      {previewVideoFailed ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={PREVIEW_POSTER}
                          alt="SuperToby: ToadGods Lore gameplay with the updated Toby, Taboshi leaves, and treasure chests"
                          className="absolute inset-0 h-full w-full object-cover object-center"
                        />
                      ) : (
                        <video
                          ref={previewVideoRef}
                          className="absolute inset-0 h-full w-full object-cover object-center"
                          poster={PREVIEW_POSTER}
                          muted
                          loop
                          autoPlay
                          playsInline
                          preload="metadata"
                          aria-hidden="true"
                          onError={() => setPreviewVideoFailed(true)}
                        >
                          <source src={PREVIEW_TRAILER} type="video/mp4" />
                        </video>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#000d1a] via-[#001126]/25 to-transparent" />
                      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 px-4 pb-20 pt-4 sm:pb-4">
                        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-b from-[#f0c75a] via-[#e0b23a] to-[#b8891f] text-[#001F3F] shadow-[0_0_28px_rgba(224,178,58,0.45)] transition-transform group-hover:scale-105">
                          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" />
                          </svg>
                        </span>
                        <span className="font-serif text-lg tracking-wide text-[#fff1b8]">Play SuperToby</span>
                        <span className="text-xs uppercase tracking-[0.22em] text-[#e0b23a]">Tap to start the full game</span>
                      </div>
                    </div>
                  </button>
                ) : (
                  <div className="relative h-[min(78dvh,calc(100dvh-12.5rem))] w-full bg-[#0b1a2e]">
                    {gameFrameUrl ? (
                      <iframe
                        ref={gameFrameRef}
                        src={gameFrameUrl}
                        className="absolute inset-0 h-full w-full border-0"
                        allow="gamepad; autoplay; fullscreen"
                        loading="eager"
                        title="SuperToby Game"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-sm text-sky-100/70">
                        Loading Super Toby…
                      </div>
                    )}
                    {awaitingPlayAgain && (
                      <div className="absolute inset-x-3 bottom-3 rounded-xl border border-[#e0b23a]/40 bg-[#001126]/92 px-3 py-3 text-center">
                        <p className="text-sm text-[#fff1b8]">
                          {lastReceivedScore !== null ? `Score ${lastReceivedScore.toLocaleString()}` : "Run finished"}
                          {lastPointsEarned !== null ? ` · +${lastPointsEarned} points` : ""}
                        </p>
                        <Button
                          onClick={() => {
                            const frame = gameFrameRef.current?.contentWindow
                            const origin = gameFrameUrl ? new URL(gameFrameUrl).origin : "*"
                            frame?.postMessage(remixPlayAgainMessage(), origin)
                            resetRunScoreGuard()
                            setAwaitingPlayAgain(false)
                          }}
                          className="metal-gold mt-2 min-h-11 w-full font-semibold"
                        >
                          Play Again
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {lastReceivedScore !== null && (
                <div className="rounded-xl border border-[#e0b23a]/40 bg-[#001F3F]/90 px-4 py-3 text-sm text-[#fff1b8]">
                  Last score: {lastReceivedScore.toLocaleString()}
                  {lastPointsEarned !== null ? ` · +${lastPointsEarned} points` : ""}
                </div>
              )}
              {statusNote && (
                <p className="text-sm text-sky-100/75" role="status">
                  {statusNote}
                </p>
              )}
            </section>

            <aside className="space-y-4">
              <section className="rounded-2xl border border-[#e0b23a]/30 bg-[#001F3F]/85 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="font-serif text-lg tracking-wide">Your run</h2>
                  {isLoading && <span className="text-xs text-sky-100/50">Loading stats…</span>}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2">
                  {statTiles.map((tile) => {
                    const Icon = tile.icon
                    return (
                      <div key={tile.label} className="rounded-xl border border-[#e0b23a]/20 bg-[#001126]/70 px-3 py-3 text-center">
                        <Icon className="mx-auto mb-1 text-[#e0b23a]" />
                        <p className="text-lg font-bold tabular-nums">{tile.value}</p>
                        <p className="text-[10px] uppercase tracking-wide text-sky-100/60">{tile.label}</p>
                      </div>
                    )
                  })}
                </div>
              </section>

              <section className="rounded-2xl border border-[#e0b23a]/30 bg-[#001F3F]/85 p-4">
                <h2 className="mb-3 font-serif text-lg tracking-wide">Points and claims</h2>
                <div className="mb-3 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-[#e0b23a]/20 bg-[#001126]/70 px-3 py-3">
                    <p className="text-[9px] uppercase tracking-wide text-[#e0b23a]/80 min-[390px]:text-[10px]">All unclaimed points</p>
                    <p className="text-xl font-bold tabular-nums text-[#e0b23a]">
                      {availablePoints === null ? "—" : availablePoints.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#e0b23a]/20 bg-[#001126]/70 px-3 py-3">
                    <p className="flex items-center gap-1 text-[9px] uppercase tracking-wide text-[#e0b23a]/80 min-[390px]:text-[10px]">
                      <DropletIcon size={13} className="text-[#e0b23a]" />
                      Today&apos;s game points
                    </p>
                    <p className="text-xl font-bold tabular-nums">
                      {rewards ? `${rewards.pointsEarnedToday}/${rewards.dailyPointsCap}` : signedIn ? "…" : "—"}
                    </p>
                  </div>
                </div>
                <ul className="space-y-2 text-sm text-sky-100/75">
                  {GAME_PLAY_RULE_LINES.map((line) => (
                    <li key={line} className="flex gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#e0b23a]" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
                {!signedIn && (
                  <div className="mt-3 space-y-2">
                    <p className="text-sm text-[#e0b23a]">
                      Connect a wallet here or on the main app to save runs and earn points.
                    </p>
                    <Button
                      onClick={() => wallet.requestConnect()}
                      className="metal-gold min-h-11 w-full font-semibold"
                    >
                      Connect wallet
                    </Button>
                  </div>
                )}
                {signedIn && !userFid && !walletSessionReady && (
                  <p className="mt-3 text-sm text-[#e0b23a]">
                    You will be asked to sign in with your wallet before a scored run starts.
                  </p>
                )}
                {signedIn && !userFid && walletSessionReady && (
                  <p className="mt-3 text-sm text-[#e0b23a]">
                    Wallet signed in. Finished runs save to this account.
                  </p>
                )}
                <Link href="/" className="mt-4 block">
                  <Button className="metal-blue min-h-11 w-full font-semibold">Claim from the main app</Button>
                </Link>
              </section>

              <section className="rounded-2xl border border-[#e0b23a]/30 bg-[#001F3F]/85 p-4">
                <h2 className="mb-3 font-serif text-lg tracking-wide">How to play</h2>
                <ul className="space-y-2 text-sm text-sky-100/75">
                  <li className="flex gap-2"><TrophyIcon className="mt-0.5 shrink-0 text-[#e0b23a]" /><span>Higher scores raise the point bonus for that run.</span></li>
                  <li className="flex gap-2"><GemIcon className="mt-0.5 shrink-0 text-[#e0b23a]" /><span>Treasures add a small extra bonus, capped per run.</span></li>
                  <li className="flex gap-2"><ControllerIcon size={18} className="mt-0.5 shrink-0 text-[#e0b23a]" /><span>Each finished run counts toward Games Played on the leaderboard.</span></li>
                  <li className="flex gap-2"><ClockIcon className="mt-0.5 shrink-0 text-[#e0b23a]" /><span>Stay in a run for at least 15 seconds so the server can save it.</span></li>
                </ul>
              </section>
            </aside>
          </div>
        </div>
        <FanNote />
      </main>
    </SafeAreaWrapper>
  )
}
