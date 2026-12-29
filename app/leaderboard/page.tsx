"use client"
import { profileFetch } from "@/lib/profile-auth"

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import Image from "next/image"
import { FanNote } from "@/components/fan-note"
import { SafeAreaWrapper } from "@/components/safe-area-wrapper"
import { ControllerIcon, DropletIcon, ToadIcon } from "@/components/leaderboard-icons"
import { UserIdentity } from "@/components/user-identity"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { useQuickAuth } from "@/hooks/use-quick-auth"
import { useAppWallet } from "@/components/wallet/app-wallet-provider"
import { authFetch } from "@/lib/auth-fetch"
import { formatLastActive, formatPlayTime, liveStreakDays } from "@/lib/leaderboard-format"
import { CycleLeaderboardPanel } from "@/components/cycle-leaderboard-panel"
import { cycleDisplayName, defaultCycle1, pickCurrentCycle, seasonSchedule } from "@/lib/tournament-cycles"
import { LeaderboardRankBadge } from "@/components/leaderboard-rank-badge"

interface LeaderboardUser {
  fid: number
  username: string
  displayName: string
  pfpUrl?: string
  points: number
  items?: number
  rank: number
  lastActive: string
  streakDays: number
  gamesPlayed: number
  totalScore: number
  highScore: number
  treasuresFound: number
  timePlayedMinutes: number
  /** Number of claims ("Drips"). A public count only: no amounts, tokens or tx details. */
  dripCount?: number
  isCurrentUser?: boolean
  // Private fields: only present on the caller's own verified row (?me=1).
  walletAddress?: string
  custodyAddress?: string
  claimedTokens?: number
  availablePoints?: number
}

interface LeaderboardResponse {
  users: LeaderboardUser[]
  totalUsers: number
  /** Rows matching the current search; pagination follows this, not totalUsers. */
  totalMatches?: number
  /** Board-wide totals across all profiles (server-side), not just this page. */
  totals?: { drips: number; gamesPlayed: number }
  lastUpdated: string
  source: string
}

export default function LeaderboardPage() {
  return (
    <Suspense fallback={
      <SafeAreaWrapper>
        <div className="min-h-screen bg-[#001F3F] flex items-center justify-center">
          <div className="text-white text-lg animate-pulse">Loading leaderboard...</div>
        </div>
      </SafeAreaWrapper>
    }>
      <LeaderboardContent />
    </Suspense>
  )
}

function LeaderboardContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const { sdk, isFarcasterEnvironment } = useFarcasterSDK()
  const { user: currentUser } = useQuickAuth(sdk)
  const wallet = useAppWallet()

  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchInput, setSearchInput] = useState("")
  const [searchTerm, setSearchTerm] = useState("")
  const requestSeq = useRef(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [currentUserPosition, setCurrentUserPosition] = useState<LeaderboardUser | null>(null)
  const tabParam = searchParams.get("tab")
  const [boardTab, setBoardTab] = useState<"cycle" | "alltime">(tabParam === "alltime" ? "alltime" : "cycle")
  const [cycleLabel, setCycleLabel] = useState(() => cycleDisplayName(pickCurrentCycle(seasonSchedule()).cycleNumber || defaultCycle1().cycleNumber))
  const selectBoardTab = (next: "cycle" | "alltime") => {
    setBoardTab(next)
    const params = new URLSearchParams(searchParams.toString())
    params.set("tab", next)
    router.replace(`/leaderboard?${params.toString()}`, { scroll: false })
  }

  useEffect(() => {
    void fetch("/api/tournament?meta=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.cycle?.cycleNumber) setCycleLabel(cycleDisplayName(data.cycle.cycleNumber))
      })
      .catch(() => {})
  }, [])

  // Edit profile state
  const [showEditProfile, setShowEditProfile] = useState(false)
  const [editName, setEditName] = useState("")
  const [editPfpUrl, setEditPfpUrl] = useState("")
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [profileSaveMsg, setProfileSaveMsg] = useState("")
  const [isUploadingPfp, setIsUploadingPfp] = useState(false)

  // Identity for "you" highlighting comes from the Farcaster SDK, a signed-in
  // wallet, or a ?fid= param. The public board is never keyed on a private
  // resolve-identity lookup (that used to refetch the list after the first paint).
  const paramFid = searchParams.get("fid")
  const currentFid = currentUser?.fid || (paramFid ? parseInt(paramFid, 10) : null)
  const currentWalletAddress = wallet?.address?.toLowerCase() || null
  const isLoggedIn = !!(currentFid || currentWalletAddress)

  const fetchLeaderboard = async (page = 1, search = "") => {
    // Only the newest request may update the board (typing fires several in a row).
    const seq = ++requestSeq.current
    try {
      setIsLoading(true)
      const params = new URLSearchParams({
        page: page.toString(),
        limit: "50",
        ...(search && { search }),
      })

      // Public board (cacheable, no wallets or holdings), plus the caller's own row
      // through a verified request (Quick Auth or wallet session) when signed in.
      const [response, meRow] = await Promise.all([
        fetch(`/api/leaderboard?${params}`),
        isLoggedIn
          ? authFetch(sdk, `/api/leaderboard?${params}&me=1`)
              .then(async (r) => (r.ok ? ((await r.json())?.currentUser as LeaderboardUser | null) : null))
              .catch(() => null)
          : Promise.resolve(null),
      ])
      if (seq !== requestSeq.current) return
      if (!response.ok) {
        throw new Error(`Failed to fetch leaderboard: ${response.status}`)
      }

  const data = await response.json()
  if (seq !== requestSeq.current) return
  const users: LeaderboardUser[] = (data.users || []).map((u: LeaderboardUser) =>
    (meRow && meRow.fid && u.fid === meRow.fid) || (currentFid && String(u.fid) === String(currentFid))
      ? { ...u, ...(meRow && u.fid === meRow.fid ? meRow : {}), rank: u.rank, isCurrentUser: true }
      : u,
  )
  setLeaderboard({ ...data, users })
  // Own rank stays pinned: the verified ?me=1 row, else the row matched by FID on this page.
  const ownRow = meRow || users.find((u) => u.isCurrentUser)
  if (ownRow) {
    setCurrentUserPosition(ownRow)
  } else {
    setCurrentUserPosition(null)
  }
  setError(null)
    } catch (err) {
      if (seq !== requestSeq.current) return
      console.error("Leaderboard fetch error:", err)
      setError(err instanceof Error ? err.message : "Failed to load leaderboard")
    } finally {
      if (seq === requestSeq.current) setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchLeaderboard(currentPage, searchTerm)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchLeaderboard is not memoized; refetch is keyed on these inputs
  }, [currentPage, searchTerm, currentUser?.fid, wallet?.address])

  // Pre-fill edit form when we know the current user (re-run when wallet connects)
  useEffect(() => {
    if (isLoggedIn) {
      // First try to find user in leaderboard
      if (leaderboard) {
        const me = leaderboard.users.find((u) => isCurrentUser(u))
        if (me) {
          setEditName(me.displayName || me.username || "")
          setEditPfpUrl(me.pfpUrl || "")
          return
        }
      }
      // If not in leaderboard, use wallet address for default name or Base App profile
      if (wallet?.baseAppProfile?.displayName) {
        setEditName(wallet.baseAppProfile.displayName)
        if (wallet.baseAppProfile.pfpUrl) {
          setEditPfpUrl(wallet.baseAppProfile.pfpUrl)
        }
      } else if (wallet?.address) {
        setEditName(`Toad ${wallet.address.slice(0, 6)}`)
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- isCurrentUser is a non-memoized helper
  }, [isLoggedIn, leaderboard, currentFid, currentWalletAddress, wallet?.address, wallet?.baseAppProfile])

  // Debounced: one request after typing pauses, not one per keystroke.
  useEffect(() => {
    const next = searchInput.trim()
    if (next === searchTerm) return
    const t = setTimeout(() => {
      setSearchTerm(next)
      setCurrentPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [searchInput, searchTerm])

  const handleSearch = (term: string) => setSearchInput(term)

  // Escape closes the edit-profile dialog.
  useEffect(() => {
    if (!showEditProfile) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowEditProfile(false)
        setProfileSaveMsg("")
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [showEditProfile])

  const goToPage = (page: number) => {
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const totalMatches = leaderboard ? (leaderboard.totalMatches ?? leaderboard.totalUsers ?? 0) : 0
  const totalPages = Math.max(1, Math.ceil(totalMatches / 50))

  const handleSaveProfile = useCallback(async () => {
    if (!isLoggedIn) return
    setIsSavingProfile(true)
    setProfileSaveMsg("")

    try {
      const response = await profileFetch(sdk, "/api/update-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fid: currentFid || null,
          walletAddress: currentWalletAddress,
          displayName: editName.trim(),
          pfpUrl: editPfpUrl.trim(),
        }),
      }, currentWalletAddress)

      const result = await response.json()
      if (result.success) {
        setProfileSaveMsg("Profile updated!")
        setShowEditProfile(false)
        fetchLeaderboard(currentPage, searchTerm)
      } else {
        setProfileSaveMsg(result.error || "Failed to save")
      }
    } catch {
      setProfileSaveMsg("Error saving profile")
    } finally {
      setIsSavingProfile(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchLeaderboard is not memoized; sdk read at call time
  }, [isLoggedIn, currentFid, currentWalletAddress, editName, editPfpUrl, currentPage, searchTerm])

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
      }, currentWalletAddress)

      const result = await response.json()
      if (result.url) {
        setEditPfpUrl(result.url)
        setProfileSaveMsg("Photo uploaded! Click Save to apply.")
      } else {
        setProfileSaveMsg(result.error || "Upload failed")
      }
    } catch {
      setProfileSaveMsg("Failed to upload photo")
    } finally {
      setIsUploadingPfp(false)
    }
  }, [sdk, currentWalletAddress])

  // Use server-side flag (reliable, handles case-insensitive wallet matching on DB)
  // Falls back to client-side matching if flag not present
  const isCurrentUser = (user: LeaderboardUser) => {
    if (user.isCurrentUser) return true
    if (!isLoggedIn) return false
    if (currentFid && String(user.fid) === String(currentFid)) return true
    // Other people's rows carry no wallet; the own row is matched by FID or the verified ?me=1 flag.
    return false
  }

  if (error && !leaderboard) {
    // Inline on the All-Time tab so the Cycle 1 toggle stays available.
  }

  return (
    <SafeAreaWrapper>
      <div role="main" className="agent-clearance min-h-dvh overflow-x-hidden bg-[radial-gradient(ellipse_at_top,#0a2a52_0%,#001126_45%,#000d1a_100%)] px-3 pb-36 pt-28 text-white min-[481px]:pt-20 sm:px-5 sm:pb-24">
        <div className="max-w-4xl mx-auto">

          {/* Pulse animation for current user */}
          <style>{`
            @keyframes glowPulse {
              0%, 100% { box-shadow: 0 0 4px rgba(224, 178, 58, 0.3), inset 0 0 4px rgba(224, 178, 58, 0.05); border-color: rgba(224, 178, 58, 0.5); }
              50% { box-shadow: 0 0 16px rgba(224, 178, 58, 0.6), inset 0 0 8px rgba(224, 178, 58, 0.1); border-color: rgba(224, 178, 58, 0.9); }
            }
            .glow-pulse {
              animation: glowPulse 3s ease-in-out infinite;
            }
            @media (prefers-reduced-motion: reduce) {
              .glow-pulse { animation: none; box-shadow: 0 0 10px rgba(224, 178, 58, 0.45); }
            }
          `}</style>

          {/* Header */}
          <div className="mb-6">
            <div className="mb-4 flex items-center justify-between gap-2 pr-24 sm:pr-36">
              <div>
                <p className="text-[10px] uppercase tracking-[0.3em] text-[#e0b23a]">⛩️ leaderboard</p>
                <h1 className="text-2xl sm:text-3xl font-bold text-balance">bushidØ toadz</h1>
              </div>
              <div className="flex gap-2">
                {isLoggedIn && (
                  <Button
                    onClick={() => setShowEditProfile(true)}
                    className="min-h-11 border border-[#e0b23a]/50 bg-transparent text-[#fff1b8] hover:bg-[#e0b23a]/10 text-sm"
                  >
                    Edit Profile
                  </Button>
                )}
              </div>
            </div>

            <div className="text-sm text-sky-100/60 mb-4 text-pretty">
              {boardTab === "cycle"
                ? `${cycleLabel} of 7. Play Super Toby, stack points, and claim drips before the waters still.`
                : "the toadgang, ranked by points. patience is rewarded. 🔺"}
            </div>

            <div
              className="mb-4 grid grid-cols-2 rounded-full border border-[#e0b23a]/35 bg-[#001126] p-1"
              role="tablist"
              aria-label="Leaderboard view"
            >
              <button
                type="button"
                role="tab"
                aria-selected={boardTab === "cycle"}
                onClick={() => selectBoardTab("cycle")}
                className={`min-h-11 rounded-full px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e0b23a] ${
                  boardTab === "cycle"
                    ? "bg-[#e0b23a] text-[#001F3F] shadow-[0_0_16px_rgba(224,178,58,0.25)]"
                    : "text-[#fff1b8] hover:bg-[#e0b23a]/10"
                }`}
              >
                {cycleLabel}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={boardTab === "alltime"}
                onClick={() => selectBoardTab("alltime")}
                className={`min-h-11 rounded-full px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e0b23a] ${
                  boardTab === "alltime"
                    ? "bg-[#e0b23a] text-[#001F3F] shadow-[0_0_16px_rgba(224,178,58,0.25)]"
                    : "text-[#fff1b8] hover:bg-[#e0b23a]/10"
                }`}
              >
                All-Time
              </button>
            </div>

            {boardTab === "cycle" && (
              <CycleLeaderboardPanel sdk={sdk} isLoggedIn={isLoggedIn} currentFid={currentFid} />
            )}

            {/* Search */}
            {boardTab === "alltime" && (
            <div className="mb-4">
              <input
                type="search"
                aria-label="Search the leaderboard by username or FID"
                placeholder="Search by username or FID…"
                value={searchInput}
                onChange={(e) => handleSearch(e.target.value)}
                aria-busy={isLoading}
                maxLength={40}
                enterKeyHint="search"
                className="w-full rounded-lg border border-[#e0b23a]/40 bg-[#001F3F] px-4 py-2.5 text-white placeholder:text-sky-100/40 focus:border-[#e0b23a] focus:outline-none focus:ring-2 focus:ring-[#e0b23a]/30"
              />
            </div>
            )}

            {boardTab === "alltime" && isLoading && !leaderboard && (
              <div className="space-y-3" role="status" aria-live="polite">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-4 rounded-2xl border border-[#e0b23a]/20 bg-[#001F3F] p-4">
                    <div className="h-11 w-11 animate-pulse rounded-full bg-[#e0b23a]/20" />
                    <div className="h-10 w-10 animate-pulse rounded-full bg-[#e0b23a]/20" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-1/3 animate-pulse rounded bg-[#e0b23a]/20" />
                      <div className="h-2.5 w-1/4 animate-pulse rounded bg-[#e0b23a]/10" />
                    </div>
                  </div>
                ))}
                <span className="sr-only">Loading the bushidØ toadz leaderboard…</span>
              </div>
            )}

            {error && !leaderboard && boardTab === "alltime" && (
              <div role="alert" className="rounded-2xl border border-red-500/60 bg-[#001F3F] p-6 text-center">
                <div className="mb-2 font-semibold text-red-300">🌫️ the mist drifted in</div>
                <div className="mb-3 text-white">The leaderboard could not load.</div>
                <div className="mb-4 text-sm text-gray-400">{error}</div>
                <Button
                  onClick={() => fetchLeaderboard(currentPage, searchTerm)}
                  className="min-h-11 bg-[#e0b23a] text-[#001F3F] hover:bg-[#f0c75a]"
                >
                  Try Again
                </Button>
              </div>
            )}

            {boardTab === "alltime" && error && leaderboard && (
              <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-400/50 bg-[#001F3F] px-3 py-2 text-sm">
                <span className="text-red-200">🌫️ the mist drifted in. The board could not refresh.</span>
                <button
                  type="button"
                  onClick={() => fetchLeaderboard(currentPage, searchTerm)}
                  className="min-h-11 shrink-0 rounded-md px-3 font-semibold text-[#e0b23a] hover:bg-[#e0b23a]/10"
                >
                  Try again
                </button>
              </div>
            )}

            {/* Stats: three board-wide numbers */}
            {boardTab === "alltime" && leaderboard && (
              <div className="mb-4 rounded-xl border border-[#e0b23a]/30 bg-[#001F3F]/80 px-2 py-4">
                <div className="grid grid-cols-3 divide-x divide-[#e0b23a]/20 text-center">
                  <div className="px-1">
                    <div className="text-xl font-bold tabular-nums text-sky-300 sm:text-2xl">
                      {(leaderboard.totalUsers ?? 0).toLocaleString()}
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-1 text-[11px] uppercase tracking-wide text-[#e0b23a]/80"><ToadIcon size={17} className="shrink-0 text-[#e0b23a]" /> Active Toadz</div>
                  </div>
                  <div className="px-1">
                    <div className="text-xl font-bold tabular-nums text-sky-300 sm:text-2xl">
                      {(
                        leaderboard.totals?.gamesPlayed ??
                        leaderboard.users.reduce((sum, user) => sum + (user.gamesPlayed ?? 0), 0)
                      ).toLocaleString()}
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-1 text-[11px] uppercase tracking-wide text-[#e0b23a]/80"><ControllerIcon size={17} className="shrink-0 text-[#e0b23a]" /> Games Played</div>
                  </div>
                  <div className="px-1">
                    <div className="text-xl font-bold tabular-nums text-[#e0b23a] sm:text-2xl">
                      {(
                        leaderboard.totals?.drips ??
                        leaderboard.users.reduce((sum, user) => sum + (user.dripCount ?? 0), 0)
                      ).toLocaleString()}
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-1 text-[11px] uppercase tracking-wide text-[#e0b23a]/80"><DropletIcon size={17} className="shrink-0 text-[#e0b23a]" /> Drips</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Edit Profile Modal */}
          {showEditProfile && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="edit-profile-title">
              <div className="bg-[#001126] border border-[#e0b23a]/40 rounded-xl p-6 w-full max-w-sm">
                <h2 id="edit-profile-title" className="text-lg font-bold text-white mb-4">Edit Your Profile</h2>

                <label htmlFor="lb-edit-name" className="block text-xs text-gray-400 mb-1">Display Name</label>
                <input
                  id="lb-edit-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Your display name"
                  maxLength={50}
                  className="w-full bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-[#e0b23a] mb-4"
                />

                <label htmlFor="lb-edit-pfp" className="block text-xs text-gray-400 mb-1">Profile Picture</label>
                <div className="flex gap-2 mb-2">
                  <input
                    id="lb-edit-pfp"
                    type="url"
                    value={editPfpUrl}
                    onChange={(e) => setEditPfpUrl(e.target.value)}
                    placeholder="Paste image URL or upload below"
                    className="flex-1 bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-[#e0b23a] text-sm"
                  />
                </div>
                <label className="block w-full cursor-pointer mb-2">
                  <div className={`flex items-center justify-center gap-2 bg-gray-800 border border-dashed border-gray-500 rounded-lg px-3 py-2.5 text-sm hover:border-[#e0b23a] hover:bg-gray-700 transition-colors ${isUploadingPfp ? "opacity-50 pointer-events-none" : ""}`}>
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
                {editPfpUrl && (
                  <div className="flex items-center gap-3 mb-4 mt-2">
                    <Image
                      src={editPfpUrl}
                      alt="Preview"
                      width={40}
                      height={40}
                      unoptimized
                      className="w-10 h-10 rounded-full object-cover border border-gray-600"
                      onError={(e) => {
                        // Broken link: hide the preview instead of sending the wallet to a third-party avatar service.
                        ;(e.target as HTMLImageElement).style.visibility = "hidden"
                      }}
                    />
                    <span className="text-sm text-gray-300">{editName || "Preview"}</span>
                  </div>
                )}

                {profileSaveMsg && (
                  <p className={`text-xs mb-3 ${profileSaveMsg.includes("Error") || profileSaveMsg.includes("Failed") ? "text-red-400" : "text-green-400"}`}>
                    {profileSaveMsg}
                  </p>
                )}

                <div className="flex gap-2">
                  <Button
                    onClick={handleSaveProfile}
                    disabled={isSavingProfile || !editName.trim()}
                    className="text-[#001F3F] min-h-11 flex-1 bg-[#e0b23a] hover:bg-[#f0c75a] disabled:opacity-50"
                  >
                    {isSavingProfile ? "Saving..." : "Save"}
                  </Button>
                  <Button
                    onClick={() => { setShowEditProfile(false); setProfileSaveMsg("") }}
                    variant="outline"
                    className="min-h-11 flex-1 border-gray-600 text-gray-300 hover:bg-gray-800"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Your Position - Always visible if logged in and not in top 50 */}
          {boardTab === "alltime" && currentUserPosition && isLoggedIn && (
            <div className="mb-6">
              <h2 className="mb-2 text-sm font-semibold text-sky-100/60">Your position</h2>
              <div className="glow-pulse bg-[#e0b23a]/10 border-2 border-[#e0b23a] rounded-xl p-3 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
                    <div className="text-center min-w-[44px]">
                      <div className="text-2xl font-bold text-[#e0b23a]">#{currentUserPosition.rank}</div>
                    </div>
                    <UserIdentity
                      fid={currentUserPosition.fid}
                      username={currentUserPosition.username}
                      displayName={currentUserPosition.displayName}
                      pfpUrl={currentUserPosition.pfpUrl}
                      size="md"
                    />
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold tabular-nums text-[#e0b23a]">{(currentUserPosition.points ?? 0).toLocaleString()}</div>
                    <div className="text-xs text-gray-400">points</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Leaderboard */}
          {boardTab === "alltime" && leaderboard && leaderboard.users.length > 0 ? (
            <ol className="space-y-3" aria-label="Leaderboard rankings">
              {leaderboard.users.map((user) => {
                const isSelf = isCurrentUser(user)
                return (
                  <li
                    key={`${user.fid}-${user.rank}`}
                    aria-current={isSelf ? "true" : undefined}
                    className={`rounded-2xl border bg-[#001F3F]/90 p-3 sm:p-4 transition-colors duration-200 hover:bg-[#0a2a52] ${
                      user.rank > 8 ? "[contain-intrinsic-size:auto_260px] [content-visibility:auto]" : ""
                    } ${
                      isSelf
                        ? "glow-pulse border-[#e0b23a] bg-[#e0b23a]/5"
                        : user.rank <= 3
                          ? user.rank === 1
                            ? "border-[#e0b23a] bg-gradient-to-r from-[#e0b23a]/15 to-[#001F3F]"
                            : user.rank === 2
                              ? "border-slate-300/70 bg-gradient-to-r from-slate-300/10 to-[#001F3F]"
                              : "border-amber-700 bg-gradient-to-r from-amber-700/15 to-[#001F3F]"
                          : "border-[#e0b23a]/25"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
                        <div className="flex flex-col items-center gap-1">
                          <LeaderboardRankBadge rank={user.rank} isSelf={isSelf} />
                          {isSelf && <div className="text-[10px] font-semibold text-[#e0b23a]">YOU</div>}
                        </div>

                        {/* User Identity */}
                        <UserIdentity
                          address={user.walletAddress || user.custodyAddress}
                          fid={user.fid}
                          username={user.username}
                          displayName={user.displayName}
                          pfpUrl={user.pfpUrl}
                          size="md"
                        />

                        {/* Last Active */}
                        <div className="ml-auto hidden text-xs text-sky-100/50 sm:block">{formatLastActive(user.lastActive)}</div>
                      </div>

                      {/* Points */}
                      <div className="shrink-0 pl-2 text-right">
                        <div className={`text-lg font-bold tabular-nums ${isSelf ? "text-[#fff1b8]" : "text-[#e0b23a]"}`}>
                          {(user.points ?? 0).toLocaleString()}
                        </div>
                        <div className="text-xs text-gray-400">points</div>
                      </div>
                    </div>

                    {/* Detailed Stats */}
                    <div className="mt-3 grid grid-cols-3 gap-x-2 gap-y-3 border-t border-[#e0b23a]/20 pt-3 text-sm">
                      <div className="text-center">
                        <div className="font-semibold text-sky-300">{(user.highScore ?? 0).toLocaleString()}</div>
                        <div className="text-xs text-gray-400">High Score</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-sky-300">{(user.treasuresFound ?? 0).toLocaleString()}</div>
                        <div className="text-xs text-gray-400">Treasures</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-[#e0b23a]">{(user.dripCount ?? 0).toLocaleString()}</div>
                        <div className="flex items-center justify-center gap-1 text-xs text-gray-400"><DropletIcon size={13} className="shrink-0 text-[#e0b23a]" /> Drips</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-sky-300">{(user.gamesPlayed ?? 0).toLocaleString()}</div>
                        <div className="text-xs text-gray-400">Games</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-sky-300">{formatPlayTime(user.timePlayedMinutes)}</div>
                        <div className="text-xs text-gray-400">Play Time</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-[#e0b23a]">{(user.totalScore ?? 0).toLocaleString()}</div>
                        <div className="text-xs text-gray-400">Total Score</div>
                      </div>
                    </div>

                    {/* Additional Stats */}
                    <div className="mt-3 flex justify-between gap-2 text-xs text-sky-100/50">
                      {(() => {
                        const streak = liveStreakDays(user.streakDays, user.lastActive)
                        return streak > 0 ? <span>{"🔥"} {streak} day{streak === 1 ? "" : "s"} streak</span> : <span aria-hidden="true" />
                      })()}
                      <span className="sm:hidden">{formatLastActive(user.lastActive)}</span>
                    </div>
                  </li>
                )
              })}
            </ol>
          ) : boardTab === "alltime" ? (
            <div className="rounded-xl border border-dashed border-[#e0b23a]/40 py-12 text-center">
              <div className="text-5xl mb-3" aria-hidden="true">{"🌀"}</div>
              <div className="text-xl font-semibold mb-2">{searchTerm ? "no toad by that name" : "the pond is quiet"}</div>
              <div className="text-sky-100/60">
                {searchTerm ? "Try a different username or FID." : "Be the first toad on the leaderboard. 🔺"}
              </div>
              {leaderboard && searchTerm && (
                <div className="mt-4 text-sm text-sky-100/40">
                  {(leaderboard.totalUsers ?? 0).toLocaleString()} toads ranked, none match your search
                </div>
              )}
            </div>
          ) : null}

          {/* Pagination */}
          {boardTab === "alltime" && leaderboard && totalMatches > 50 && (
            <nav className="mt-8 flex items-center justify-center gap-2" aria-label="Leaderboard pages">
              <Button
                onClick={() => goToPage(Math.max(1, currentPage - 1))}
                disabled={currentPage === 1 || isLoading}
                className="min-h-11 bg-[#e0b23a] text-[#001F3F] hover:bg-[#f0c75a] disabled:bg-[#001F3F] disabled:text-sky-100/40"
              >
                Previous
              </Button>
              <span className="px-3 py-2 text-sm text-sky-100/60 tabular-nums" aria-live="polite">
                Page {currentPage} of {totalPages}
              </span>
              <Button
                onClick={() => goToPage(currentPage + 1)}
                disabled={currentPage >= totalPages || isLoading}
                className="min-h-11 bg-[#e0b23a] text-[#001F3F] hover:bg-[#f0c75a] disabled:bg-[#001F3F] disabled:text-sky-100/40"
              >
                Next
              </Button>
            </nav>
          )}
        </div>
      </div>
      <FanNote />
    </SafeAreaWrapper>
  )
}
