"use client"

import { useEffect, useState, useCallback, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { useFarcasterSdk } from "@/hooks/use-farcaster-sdk"
import { useQuickAuth } from "@/hooks/use-quick-auth"
import { useWallet } from "@/hooks/use-wallet"
import { Coins, Trophy, Clock, Star, Target, Zap, ArrowLeft } from 'lucide-react'
import Link from "next/link"

interface GameStats {
  score: number
  highScore: number
  gamesPlayed: number
  totalPlayTime: number
  treasuresCollected: number
  averageScore: number
}

export default function GamePage() {
  const { sdk, isReady } = useFarcasterSdk()
  const { user, isFarcasterEnvironment } = useQuickAuth(sdk)
  const wallet = useWallet(sdk, isFarcasterEnvironment)
  
  // Use the REAL Farcaster FID only. For wallet-only users we pass the wallet
  // address and let the server derive the canonical pseudo-FID (lib/wallet-fid),
  // so game stats land on the same row as points/profile and sync to the leaderboard.
  const userFid = user?.fid || null
  
  const [gameStats, setGameStats] = useState<GameStats>({
    score: 0,
    highScore: 0,
    gamesPlayed: 0,
    totalPlayTime: 0,
    treasuresCollected: 0,
    averageScore: 0,
  })
  const [isLoading, setIsLoading] = useState(true)
  const [isPlaying, setIsPlaying] = useState(false)
  const [sessionStartTime, setSessionStartTime] = useState<number | null>(null)
  const [showGame, setShowGame] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [sessionSaved, setSessionSaved] = useState(false)
  const [lastSaveTime, setLastSaveTime] = useState<number>(0)
  const [lastReceivedScore, setLastReceivedScore] = useState<number | null>(null)
  // Buffers a score that arrives BEFORE the user's identity (fid/wallet) is resolved,
  // so it isn't silently dropped. Flushed by an effect once identity is available.
  const pendingScoreRef = useRef<{ score: number; treasures: number } | null>(null)
  // Tracks how many whole minutes of the CURRENT session we've already persisted.
  // Playtime saves are additive in the DB, so we only ever send the *delta* since the
  // last save -- this prevents the old double/6x over-counting bug.
  const savedPlayMinutesRef = useRef(0)

  const fetchGameStats = useCallback(async () => {
    if (!userFid && !wallet.address) return

    try {
      const response = await fetch("/api/game-stats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fid: userFid || undefined,
          walletAddress: wallet.address || undefined,
          action: "get",
        }),
      })

      if (response.ok) {
        const data = await response.json()
        if (data.success) {
          setGameStats(data.stats)
        }
      }
    } catch (error) {
      console.error("Failed to fetch game stats:", error)
    } finally {
      setIsLoading(false)
    }
  }, [userFid, wallet.address])

  const updateGameStats = useCallback(
    async (gameData: { score?: number; playTime?: number; treasures?: number; newSession?: boolean }) => {
      if (!userFid && !wallet.address) return

      try {
        const response = await fetch("/api/game-stats", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fid: userFid || undefined,
            walletAddress: wallet.address || undefined,
            action: "update",
            gameData,
          }),
        })

        if (response.ok) {
          fetchGameStats()
        }
      } catch (error) {
        console.error("Failed to update game stats:", error)
      }
    },
    [userFid, wallet.address, fetchGameStats],
  )

  // Auto-start session when game iframe loads
  useEffect(() => {
    if (showGame && !sessionStartTime) {
      setSessionStartTime(Date.now())
      setIsPlaying(true)
      setSessionSaved(false)
      savedPlayMinutesRef.current = 0 // fresh session, nothing saved yet
      // Count a new game session
      updateGameStats({ newSession: true })
    }
  }, [showGame, sessionStartTime, updateGameStats])

  // Periodically persist playtime while playing, sending only the NEW whole minutes
  // since the last save (additive in the DB). Checking every 15s keeps long sessions
  // safe without over-counting -- short sub-minute sessions are captured by endSession.
  useEffect(() => {
    if (!showGame || !sessionStartTime) return

    const interval = setInterval(() => {
      const elapsedMinutes = Math.floor((Date.now() - sessionStartTime) / 60000)
      const delta = elapsedMinutes - savedPlayMinutesRef.current
      if (delta > 0) {
        savedPlayMinutesRef.current = elapsedMinutes
        updateGameStats({ playTime: delta })
        setLastSaveTime(Date.now())
      }
    }, 15000)

    return () => clearInterval(interval)
  }, [showGame, sessionStartTime, updateGameStats])

  // Save session when user leaves the game or page
  const endSession = useCallback(() => {
    if (!sessionStartTime || sessionSaved) return

    // Total elapsed (at least 1 min so a quick play still counts) minus whatever the
    // periodic saver already persisted -> only the remaining delta is sent.
    const elapsedMinutes = Math.max(1, Math.floor((Date.now() - sessionStartTime) / 60000))
    const delta = Math.max(0, elapsedMinutes - savedPlayMinutesRef.current)
    if (delta > 0) {
      savedPlayMinutesRef.current = elapsedMinutes
      updateGameStats({ playTime: delta })
    }
    setSessionSaved(true)
    setIsPlaying(false)
    setShowGame(false)
    setSessionStartTime(null)
    fetchGameStats() // Refresh stats display
  }, [sessionStartTime, sessionSaved, updateGameStats, fetchGameStats])

  // Save on page unload / visibility change
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "hidden" && sessionStartTime && !sessionSaved) {
        const elapsedMinutes = Math.max(1, Math.floor((Date.now() - sessionStartTime) / 60000))
        const delta = Math.max(0, elapsedMinutes - savedPlayMinutesRef.current)
        if (delta <= 0) return
        savedPlayMinutesRef.current = elapsedMinutes
        // Use sendBeacon for reliability during page unload
        navigator.sendBeacon(
          "/api/game-stats",
          new Blob(
            [JSON.stringify({
              fid: userFid || undefined,
              walletAddress: wallet.address || undefined,
              action: "update",
              gameData: { playTime: delta },
            })],
            { type: "application/json" }
          )
        )
      }
    }

    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [sessionStartTime, sessionSaved, userFid, wallet.address])

  // Listen for postMessage from the SuperToby game (inside the Remix.gg iframe) for
  // automatic score syncing. The game itself must post a message when a run ends —
  // see the snippet to paste into the SuperToby game code. We accept several common
  // shapes/field names so it works regardless of exactly how the game emits it.
  useEffect(() => {
    const handleGameMessage = (event: MessageEvent) => {
      const payload = event.data
      if (!payload || typeof payload !== "object") return

      // The game runs in the remix.gg iframe. Log EVERY message from that origin so
      // we can see exactly what SuperToby emits (invaluable for diagnosing capture).
      const fromGame = event.origin.includes("remix.gg")
      if (fromGame) {
        console.log("[v0] Message from remix.gg game:", JSON.stringify(payload).slice(0, 300))
      }

      // Support both flat ({type, score}) and nested ({type, data:{score}}) shapes,
      // and a range of type names / field names the game might use.
      const type = String(payload.type || payload.event || payload.name || "").toLowerCase()
      const body = payload.data && typeof payload.data === "object" ? payload.data : payload

      // Parse score/treasures defensively. Use Number() (handles 0 correctly) and
      // accept a range of likely field names.
      const rawScore = body.score ?? body.points ?? body.finalScore ?? body.final_score ?? body.scoreValue
      const rawTreasures = body.treasures ?? body.coins ?? body.collected ?? body.gems ?? 0
      const score = Number(rawScore)
      const treasures = Number(rawTreasures) || 0

      // A message counts as a score if EITHER it has a known score-type name, OR it
      // comes from the game iframe and carries an explicit numeric score field. The
      // origin gate keeps us from capturing unrelated window messages (wallet, SDK).
      const hasKnownType =
        type === "supertoby_score" ||
        type === "game_end" ||
        type === "game_over" ||
        type === "gameover" ||
        type === "gameended" ||
        type === "score" ||
        type === "final_score"
      const hasExplicitScore = rawScore !== undefined && rawScore !== null
      const isScoreMessage = hasKnownType || (fromGame && hasExplicitScore)
      if (!isScoreMessage) return

      if (!Number.isFinite(score) || score < 0) {
        console.log("[v0] Game score message had invalid score, ignoring:", payload)
        return
      }

      console.log(`[v0] SuperToby score captured: score=${score}, treasures=${treasures} (origin=${event.origin})`)
      setLastReceivedScore(score)

      // If identity isn't resolved yet, buffer the score so it isn't lost; the flush
      // effect below saves it the moment fid/wallet becomes available.
      if (!userFid && !wallet.address) {
        console.log("[v0] Identity not ready -- buffering score until login resolves")
        pendingScoreRef.current = { score, treasures }
        return
      }
      updateGameStats({ score, treasures })
    }

    window.addEventListener("message", handleGameMessage)
    return () => window.removeEventListener("message", handleGameMessage)
  }, [updateGameStats, userFid, wallet.address])

  // Flush any score that arrived before the user's identity was known.
  useEffect(() => {
    if ((userFid || wallet.address) && pendingScoreRef.current) {
      const pending = pendingScoreRef.current
      pendingScoreRef.current = null
      console.log("[v0] Flushing buffered SuperToby score:", pending)
      updateGameStats(pending)
    }
  }, [userFid, wallet.address, updateGameStats])

  useEffect(() => {
    if (isReady) {
      fetchGameStats()
    }
  }, [isReady, fetchGameStats])

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-900 via-purple-900 to-indigo-900 text-white p-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Construction Banner */}
        <div className="bg-yellow-500/20 border border-yellow-500/50 rounded-lg p-4 text-center">
          <p className="text-yellow-300 font-semibold text-sm md:text-base">
            🔜 Under construction — game plays and activities.. stay bushidØ
          </p>
        </div>

        {/* Header */}
        <div className="relative text-center space-y-2">
          <Link href="/" className="absolute right-0 top-0 md:top-0">
            <Button
              variant="outline"
              size="sm"
              className="bg-gradient-to-r from-yellow-400 to-amber-500 hover:from-yellow-500 hover:to-amber-600 text-gray-900 border-yellow-500 font-semibold shadow-lg transition-all duration-200 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2 md:px-4"
            >
              <ArrowLeft className="w-4 h-4 md:mr-2" />
              <span className="hidden md:inline">Back</span>
            </Button>
          </Link>

          <h1 className="text-4xl font-bold bg-gradient-to-r from-yellow-400 to-orange-500 bg-clip-text text-transparent">
            🐸 SuperToby Adventure
          </h1>
          <p className="text-gray-300">Jump, collect treasures, and climb the leaderboard!</p>
          <p className="text-sm text-yellow-400">💫 All scores sync to the main Bushid0 Toadz leaderboard</p>
          {isPlaying && (
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-green-500/20 border border-green-500 rounded-lg">
              <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
              <span className="text-green-400 text-sm font-semibold">Game Active</span>
            </div>
          )}
          {lastReceivedScore !== null && (
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-yellow-500/20 border border-yellow-500 rounded-lg">
              <Trophy className="w-4 h-4 text-yellow-400" />
              <span className="text-yellow-300 text-sm font-semibold">
                Score saved: {lastReceivedScore.toLocaleString()}
              </span>
            </div>
          )}
        </div>

        {/* Game Stats Grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          <Card className="bg-white/10 backdrop-blur-lg border-white/20">
            <CardContent className="p-2 text-center">
              <Trophy className="w-5 h-5 mx-auto mb-1 text-yellow-400" />
              <p className="text-lg font-bold">{gameStats.highScore.toLocaleString()}</p>
              <p className="text-[10px] text-gray-300">High Score</p>
            </CardContent>
          </Card>

          <Card className="bg-white/10 backdrop-blur-lg border-white/20">
            <CardContent className="p-2 text-center">
              <Target className="w-5 h-5 mx-auto mb-1 text-blue-400" />
              <p className="text-lg font-bold">{gameStats.gamesPlayed.toLocaleString()}</p>
              <p className="text-[10px] text-gray-300">Games Played</p>
            </CardContent>
          </Card>

          <Card className="bg-white/10 backdrop-blur-lg border-white/20">
            <CardContent className="p-2 text-center">
              <Coins className="w-5 h-5 mx-auto mb-1 text-green-400" />
              <p className="text-lg font-bold">{gameStats.treasuresCollected.toLocaleString()}</p>
              <p className="text-[10px] text-gray-300">Treasures</p>
            </CardContent>
          </Card>

          <Card className="bg-white/10 backdrop-blur-lg border-white/20">
            <CardContent className="p-2 text-center">
              <Star className="w-5 h-5 mx-auto mb-1 text-purple-400" />
              <p className="text-lg font-bold">{Math.round(gameStats.averageScore).toLocaleString()}</p>
              <p className="text-[10px] text-gray-300">Avg Score</p>
            </CardContent>
          </Card>

          <Card className="bg-white/10 backdrop-blur-lg border-white/20">
            <CardContent className="p-2 text-center">
              <Clock className="w-5 h-5 mx-auto mb-1 text-orange-400" />
              <p className="text-lg font-bold">
                {gameStats.totalPlayTime >= 60
                  ? `${Math.floor(gameStats.totalPlayTime / 60)}h ${gameStats.totalPlayTime % 60}m`
                  : `${gameStats.totalPlayTime}m`}
              </p>
              <p className="text-[10px] text-gray-300">Play Time</p>
            </CardContent>
          </Card>

          <Card className="bg-white/10 backdrop-blur-lg border-white/20">
            <CardContent className="p-2 text-center">
              <Zap className="w-5 h-5 mx-auto mb-1 text-yellow-400" />
              <p className="text-lg font-bold">{gameStats.score.toLocaleString()}</p>
              <p className="text-[10px] text-gray-300">Current Score</p>
            </CardContent>
          </Card>
        </div>

        {/* Game Embed or Placeholder Video */}
        <Card className="bg-white/10 backdrop-blur-lg border-white/20 overflow-hidden">
          <CardContent className="p-0">
            {!showGame ? (
              <div 
                className="relative cursor-pointer group"
                onClick={() => setShowGame(true)}
              >
                <div style={{ position: "relative", paddingBottom: "177.78%", height: 0 }}>
                  <video
                    ref={(el) => {
                      if (el) el.muted = isMuted
                    }}
                    autoPlay
                    loop
                    muted={isMuted}
                    playsInline
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "contain",
                      backgroundColor: "#000",
                    }}
                    src="https://hebbkx1anhila5yf.public.blob.vercel-storage.com/20251004_161757_0002%20%281%29-tnxZOh0xIBKttpmhsWZzpH9Y0WBnaD.mp4"
                  />
                  {/* Semi-transparent play text overlay */}
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="text-white text-6xl md:text-8xl font-bold opacity-60 group-hover:opacity-80 transition-opacity drop-shadow-2xl">
                      play▶️
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      setIsMuted(!isMuted)
                    }}
                    className="absolute top-4 right-4 bg-black/60 hover:bg-black/80 rounded-full p-3 transition-all z-10"
                    aria-label={isMuted ? "Unmute" : "Mute"}
                  >
                    <span className="text-2xl">{isMuted ? "🔇" : "🔊"}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ position: "relative", paddingBottom: "177.78%", height: 0 }}>
                <iframe
                  src="https://remix.gg/g/3BHad0pbcIn1?embed=1"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    border: "none",
                  }}
                  allow="gamepad; fullscreen"
                  loading="lazy"
                  title="SuperToby Game"
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Play Button */}
        <div className="flex flex-col gap-4">
          {!showGame ? (
            <Button
              onClick={() => setShowGame(true)}
              className="w-full bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white transition-all duration-200 py-6 text-lg font-bold shadow-lg"
            >
              Play SuperToby Now
            </Button>
          ) : (
            <div className="flex gap-3">
              <Button
                onClick={() => {
                  const iframe = document.querySelector("iframe")
                  if (iframe?.requestFullscreen) {
                    iframe.requestFullscreen()
                  }
                }}
                className="flex-1 bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-white transition-all duration-200 py-6 text-lg font-bold shadow-lg"
              >
                Play Fullscreen
              </Button>
              <Button
                onClick={() => {
                  if (document.fullscreenElement) {
                    document.exitFullscreen()
                  }
                }}
                variant="outline"
                className="flex-1 border-white/30 text-white hover:bg-white/10 transition-all duration-200 py-6 text-lg font-bold"
              >
                Exit Fullscreen
              </Button>
            </div>
          )}

          <Link href="/" className="w-full">
            <Button
              variant="outline"
              className="w-full bg-gradient-to-r from-yellow-400 to-amber-500 hover:from-yellow-500 hover:to-amber-600 text-gray-900 border-yellow-500 font-semibold shadow-lg transition-all duration-200 py-4"
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Main App
            </Button>
          </Link>
        </div>

        {/* Game Tips */}
        <Card className="bg-white/10 backdrop-blur-lg border-white/20">
          <CardContent className="p-6">
            <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
              <Star className="w-6 h-6 text-yellow-400" />
              Pro Tips
            </h3>
            <ul className="space-y-2 text-gray-300">
              <li>🎯 Higher scores earn more points on the main leaderboard</li>
              <li>💎 Collect treasures for bonus points</li>
              <li>🏆 Play daily to build your streak</li>
              <li>⚡ Master the timing for perfect jumps</li>
              <li>🐸 Every game counts toward your Bushid0 rank!</li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
