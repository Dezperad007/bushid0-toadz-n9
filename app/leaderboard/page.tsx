"use client"

import { useState, useEffect, useCallback, useMemo, Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { SafeAreaWrapper } from "@/components/safe-area-wrapper"
import { UserIdentity } from "@/components/user-identity"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { useQuickAuth } from "@/hooks/use-quick-auth"
import { useWallet } from "@/hooks/use-wallet"
import { XHandleLink } from "@/components/x-handle-link"
import { authFetch } from "@/lib/auth-fetch"

interface LeaderboardUser {
  fid: number
  username: string
  displayName: string
  pfpUrl?: string
  points: number
  transactions: number
  items: number
  tobyHoldings: number
  rank: number
  lastActive: string
  claimedTokens: number
  streakDays: number
  gamesPlayed: number
  activities: number
  totalScore: number
  highScore: number
  treasuresFound: number
  timePlayedMinutes: number
  walletAddress?: string
  custodyAddress?: string
  isCurrentUser?: boolean
}

interface LeaderboardResponse {
  users: LeaderboardUser[]
  totalUsers: number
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
  const { sdk, isFarcasterEnvironment } = useFarcasterSDK()
  const { user: currentUser } = useQuickAuth(sdk)
  const wallet = useWallet(sdk, isFarcasterEnvironment)

  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const [currentPage, setCurrentPage] = useState(1)
  const [currentUserPosition, setCurrentUserPosition] = useState<LeaderboardUser | null>(null)

  // Edit profile state
  const [showEditProfile, setShowEditProfile] = useState(false)
  const [editName, setEditName] = useState("")
  const [editPfpUrl, setEditPfpUrl] = useState("")
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [profileSaveMsg, setProfileSaveMsg] = useState("")
  const [isUploadingPfp, setIsUploadingPfp] = useState(false)

  // Resolved identity from DB (handles cross-wallet matching)
  const [resolvedFid, setResolvedFid] = useState<number | null>(null)
  const [resolvedWallet, setResolvedWallet] = useState<string | null>(null)

  // Get user identity from URL params (passed by main page during navigation)
  const paramFid = searchParams.get("fid")
  const paramWallet = searchParams.get("wallet")

  // Immediate identity from SDK/params
  const immediateFid = currentUser?.fid || (paramFid ? parseInt(paramFid, 10) : null)
  const immediateWallet = paramWallet?.toLowerCase() || wallet?.address?.toLowerCase() || null

  // Use resolved identity (from DB lookup), falling back to immediate
  const currentFid = resolvedFid || immediateFid
  const currentWalletAddress = resolvedWallet?.toLowerCase() || immediateWallet
  const isLoggedIn = !!(currentFid || currentWalletAddress)

  // Resolve identity via API -- handles the case where Base app wallet differs from Farcaster wallet
  useEffect(() => {
    const resolveIdentity = async () => {
      const fid = immediateFid
      const w = immediateWallet
      if (!fid && !w) return

      try {
        const params = new URLSearchParams()
        if (fid) params.set("fid", String(fid))
        if (w) params.set("wallet", w)

        const response = await fetch(`/api/resolve-identity?${params}`)
        if (response.ok) {
          const data = await response.json()
          if (data.fid) setResolvedFid(data.fid)
          if (data.walletAddress) setResolvedWallet(data.walletAddress)
        }
      } catch {
        // Silently fail -- we'll use immediate identity as fallback
      }
    }

    resolveIdentity()
  }, [immediateFid, immediateWallet])

  const fetchLeaderboard = async (page = 1, search = "") => {
    try {
      setIsLoading(true)
      const params = new URLSearchParams({
        page: page.toString(),
        limit: "50",
        ...(search && { search }),
        ...(currentFid && { currentFid: String(currentFid) }),
        ...(currentWalletAddress && { currentWallet: currentWalletAddress }),
      })

      const response = await fetch(`/api/leaderboard?${params}`)
      if (!response.ok) {
        throw new Error(`Failed to fetch leaderboard: ${response.status}`)
      }

  const data = await response.json()
  setLeaderboard(data)
  // Set current user position if returned (for users not in top 50)
  if (data.currentUser) {
    setCurrentUserPosition(data.currentUser)
  } else {
    setCurrentUserPosition(null)
  }
  setError(null)
    } catch (err) {
      console.error("Leaderboard fetch error:", err)
      setError(err instanceof Error ? err.message : "Failed to load leaderboard")
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchLeaderboard(currentPage, searchTerm)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchLeaderboard is not memoized; refetch is keyed on these inputs
  }, [currentPage, searchTerm, currentFid, currentWalletAddress])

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

  const handleSearch = (term: string) => {
    setSearchTerm(term)
    setCurrentPage(1)
  }

  const handleSaveProfile = useCallback(async () => {
    if (!isLoggedIn) return
    setIsSavingProfile(true)
    setProfileSaveMsg("")

    try {
      const response = await authFetch(sdk, "/api/update-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fid: currentFid || null,
          walletAddress: currentWalletAddress,
          displayName: editName.trim(),
          pfpUrl: editPfpUrl.trim(),
        }),
      })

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
    if (file.size > 4 * 1024 * 1024) {
      setProfileSaveMsg("Image must be under 4MB")
      return
    }

    setIsUploadingPfp(true)
    setProfileSaveMsg("")

    try {
      const formData = new FormData()
      formData.append("file", file)

      const response = await authFetch(sdk, "/api/upload-pfp", {
        method: "POST",
        body: formData,
      })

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
  }, [sdk])

  const formatTime = (minutes: number) => {
    if (minutes < 60) return `${minutes}m`
    const hours = Math.floor(minutes / 60)
    const mins = minutes % 60
    return `${hours}h ${mins}m`
  }

  const formatLastActive = (timestamp: string) => {
    const date = new Date(timestamp)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
    const diffDays = Math.floor(diffHours / 24)

    if (diffHours < 1) return "Just now"
    if (diffHours < 24) return `${diffHours}h ago`
    if (diffDays < 7) return `${diffDays}d ago`
    return date.toLocaleDateString()
  }

  // Use server-side flag (reliable, handles case-insensitive wallet matching on DB)
  // Falls back to client-side matching if flag not present
  const isCurrentUser = (user: LeaderboardUser) => {
    if (user.isCurrentUser) return true
    if (!isLoggedIn) return false
    if (currentFid && String(user.fid) === String(currentFid)) return true
    if (currentWalletAddress) {
      if (user.walletAddress?.toLowerCase() === currentWalletAddress) return true
      if (user.custodyAddress?.toLowerCase() === currentWalletAddress) return true
    }
    return false
  }

  if (isLoading && !leaderboard) {
    return (
      <SafeAreaWrapper>
        <div className="min-h-screen bg-black flex justify-center items-center">
          <div className="bg-[#001F3F] border-2 border-[#7B61FF] rounded-lg p-8 text-white text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#7B61FF] mx-auto mb-4"></div>
            <div>Loading Bushid0 Toadz...</div>
          </div>
        </div>
      </SafeAreaWrapper>
    )
  }

  if (error) {
    return (
      <SafeAreaWrapper>
        <div className="min-h-screen bg-black flex justify-center items-center p-4">
          <div className="bg-[#001F3F] border-2 border-red-500 rounded-lg p-8 text-white text-center max-w-md">
            <div className="text-red-400 mb-4">Error Loading Leaderboard</div>
            <div className="text-sm text-gray-400 mb-4">{error}</div>
            <Button
              onClick={() => fetchLeaderboard(currentPage, searchTerm)}
              className="bg-[#7B61FF] hover:bg-[#1652F0]"
            >
              Try Again
            </Button>
          </div>
        </div>
      </SafeAreaWrapper>
    )
  }

  return (
    <SafeAreaWrapper>
      <div className="min-h-screen bg-black text-white p-3 sm:p-5">
        <div className="max-w-4xl mx-auto">

          {/* Pulse animation for current user */}
          <style>{`
            @keyframes glowPulse {
              0%, 100% { box-shadow: 0 0 4px rgba(123, 97, 255, 0.3), inset 0 0 4px rgba(123, 97, 255, 0.05); border-color: rgba(123, 97, 255, 0.5); }
              50% { box-shadow: 0 0 16px rgba(123, 97, 255, 0.6), inset 0 0 8px rgba(123, 97, 255, 0.1); border-color: rgba(123, 97, 255, 0.9); }
            }
            .glow-pulse {
              animation: glowPulse 3s ease-in-out infinite;
            }
          `}</style>

          {/* Header */}
          <div className="mb-6">
            <div className="flex items-center justify-between mb-4">
              <h1 className="text-2xl sm:text-3xl font-bold text-balance">Bushid0 Toadz</h1>
              <div className="flex gap-2">
                {isLoggedIn && (
                  <Button
                    onClick={() => setShowEditProfile(true)}
                    className="bg-gray-700 hover:bg-gray-600 text-sm"
                  >
                    Edit Profile
                  </Button>
                )}
                <Button onClick={() => window.history.back()} className="bg-[#7B61FF] hover:bg-[#1652F0] text-sm">
                  Back
                </Button>
              </div>
            </div>

            <div className="text-sm text-gray-400 mb-4">
              Top ToadGods warriors ranked by points, scores, and achievements
            </div>

            {/* Search */}
            <div className="mb-4">
              <input
                type="text"
                placeholder="Search by username or FID..."
                value={searchTerm}
                onChange={(e) => handleSearch(e.target.value)}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white placeholder-gray-400 focus:outline-none focus:border-blue-500"
              />
            </div>

            {/* Stats */}
            {leaderboard && (
              <div className="bg-gray-900 border border-gray-700 rounded-lg p-4 mb-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                  <div>
                    <div className="text-2xl font-bold text-blue-400">{leaderboard.totalUsers}</div>
                    <div className="text-xs text-gray-400">Active Warriors</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-green-400">
                      {leaderboard.users.reduce((sum, user) => sum + user.gamesPlayed, 0)}
                    </div>
                    <div className="text-xs text-gray-400">Games Played</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-yellow-400">
                      {leaderboard.users.reduce((sum, user) => sum + user.totalScore, 0).toLocaleString()}
                    </div>
                    <div className="text-xs text-gray-400">Total Score</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-purple-400">
                      {leaderboard.users.reduce((sum, user) => sum + user.points, 0).toLocaleString()}
                    </div>
                    <div className="text-xs text-gray-400">Total Points</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Edit Profile Modal */}
          {showEditProfile && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
              <div className="bg-gray-900 border border-gray-600 rounded-xl p-6 w-full max-w-sm">
                <h2 className="text-lg font-bold text-white mb-4">Edit Your Profile</h2>

                <label className="block text-xs text-gray-400 mb-1">Display Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Your display name"
                  maxLength={50}
                  className="w-full bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-[#7B61FF] mb-4"
                />

                <label className="block text-xs text-gray-400 mb-1">Profile Picture</label>
                <div className="flex gap-2 mb-2">
                  <input
                    type="url"
                    value={editPfpUrl}
                    onChange={(e) => setEditPfpUrl(e.target.value)}
                    placeholder="Paste image URL or upload below"
                    className="flex-1 bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-[#7B61FF] text-sm"
                  />
                </div>
                <label className="block w-full cursor-pointer mb-2">
                  <div className={`flex items-center justify-center gap-2 bg-gray-800 border border-dashed border-gray-500 rounded-lg px-3 py-2.5 text-sm hover:border-[#7B61FF] hover:bg-gray-750 transition-colors ${isUploadingPfp ? "opacity-50 pointer-events-none" : ""}`}>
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
                    <img
                      src={editPfpUrl}
                      alt="Preview"
                      className="w-10 h-10 rounded-full object-cover border border-gray-600"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/identicon/svg?seed=${currentFid || currentWalletAddress}`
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
                    className="flex-1 bg-[#7B61FF] hover:bg-[#1652F0] disabled:opacity-50"
                  >
                    {isSavingProfile ? "Saving..." : "Save"}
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

          {/* Your Position - Always visible if logged in and not in top 50 */}
          {currentUserPosition && isLoggedIn && (
            <div className="mb-6">
              <h3 className="text-sm font-semibold text-gray-400 mb-2 flex items-center gap-2">
                <span>Your Position</span>
                <span className="text-xs text-gray-500">(scroll down to see full leaderboard)</span>
              </h3>
              <div className="glow-pulse bg-[#7B61FF]/10 border-2 border-[#7B61FF] rounded-lg p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-4">
                    <div className="text-center min-w-[50px]">
                      <div className="text-2xl font-bold text-[#7B61FF]">#{currentUserPosition.rank}</div>
                    </div>
                    <img
                      src={currentUserPosition.pfpUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${currentUserPosition.fid || currentUserPosition.walletAddress}`}
                      alt={currentUserPosition.displayName}
                      className="w-12 h-12 rounded-full border-2 border-[#7B61FF]"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/identicon/svg?seed=${currentUserPosition.fid || currentUserPosition.walletAddress}`
                      }}
                    />
                    <div>
                      <p className="font-semibold text-white">{currentUserPosition.displayName}</p>
                      <p className="text-sm text-gray-400">{currentUserPosition.username}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold text-[#7B61FF]">{currentUserPosition.points?.toLocaleString() || 0}</div>
                    <div className="text-xs text-gray-400">points</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Leaderboard */}
          {leaderboard && leaderboard.users.length > 0 ? (
            <div className="space-y-3">
              {leaderboard.users.map((user) => {
                const isSelf = isCurrentUser(user)
                return (
                  <div
                    key={user.fid || user.walletAddress}
                    className={`bg-gray-900 border rounded-lg p-4 transition-all duration-200 hover:bg-gray-800 ${
                      isSelf
                        ? "glow-pulse border-[#7B61FF] bg-[#7B61FF]/5"
                        : user.rank <= 3
                          ? user.rank === 1
                            ? "border-yellow-500 bg-gradient-to-r from-yellow-900/20 to-gray-900"
                            : user.rank === 2
                              ? "border-gray-400 bg-gradient-to-r from-gray-700/20 to-gray-900"
                              : "border-orange-600 bg-gradient-to-r from-orange-900/20 to-gray-900"
                          : "border-gray-700"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-4">
                        {/* Rank */}
                        <div className="text-center min-w-[40px]">
                          <div
                            className={`text-2xl font-bold ${
                              isSelf
                                ? "text-[#7B61FF]"
                                : user.rank === 1
                                  ? "text-yellow-400"
                                  : user.rank === 2
                                    ? "text-gray-400"
                                    : user.rank === 3
                                      ? "text-orange-400"
                                      : "text-blue-400"
                            }`}
                          >
                            #{user.rank}
                          </div>
                          {user.rank <= 3 && !isSelf && (
                            <div className="text-lg">{user.rank === 1 ? "🥇" : user.rank === 2 ? "🥈" : "🥉"}</div>
                          )}
                          {isSelf && (
                            <div className="text-[10px] text-[#7B61FF] font-semibold mt-0.5">YOU</div>
                          )}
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
                        <div className="text-xs text-gray-500 ml-auto">{formatLastActive(user.lastActive)}</div>
                      </div>

                      {/* Points */}
                      <div className="text-right">
                        <div className={`text-lg font-bold ${isSelf ? "text-[#7B61FF]" : "text-green-400"}`}>
                          {user.points.toLocaleString()}
                        </div>
                        <div className="text-xs text-gray-400">points</div>
                      </div>
                    </div>

                    {/* Detailed Stats */}
                    <div className="mt-4 grid grid-cols-3 gap-4 text-sm">
                      <div className="text-center">
                        <div className="font-semibold text-blue-400">{user.highScore.toLocaleString()}</div>
                        <div className="text-xs text-gray-400">High Score</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-cyan-400">
                          {(user.gamesPlayed > 0 ? Math.round(user.totalScore / user.gamesPlayed) : 0).toLocaleString()}
                        </div>
                        <div className="text-xs text-gray-400">Avg Score</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-green-400">{user.treasuresFound.toLocaleString()}</div>
                        <div className="text-xs text-gray-400">Treasures</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-purple-400">{user.gamesPlayed}</div>
                        <div className="text-xs text-gray-400">Games</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-orange-400">{formatTime(user.timePlayedMinutes)}</div>
                        <div className="text-xs text-gray-400">Play Time</div>
                      </div>
                      <div className="text-center">
                        <div className="font-semibold text-yellow-400">{user.totalScore.toLocaleString()}</div>
                        <div className="text-xs text-gray-400">Total Score</div>
                      </div>
                    </div>

                    {/* Additional Stats */}
                    <div className="mt-3 flex justify-between text-xs text-gray-500">
                      <span>{"🔥"} {user.streakDays} day streak</span>
                      <span>{"🏆"} {user.claimedTokens} claimed</span>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="text-center py-12">
              <div className="text-6xl mb-4">{"🐸"}</div>
              <div className="text-xl font-semibold mb-2">No Warriors Found</div>
              <div className="text-gray-400">
                {searchTerm ? "Try a different search term" : "Be the first to join the leaderboard!"}
              </div>
              {leaderboard && (
                <div className="mt-4 text-sm text-gray-500">
                  Database has {leaderboard.totalUsers} users but none match your search
                </div>
              )}
            </div>
          )}

          {/* Pagination */}
          {leaderboard && leaderboard.totalUsers > 50 && (
            <div className="mt-8 flex justify-center space-x-2">
              <Button
                onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                disabled={currentPage === 1}
                className="bg-gray-700 hover:bg-gray-600 disabled:bg-gray-800"
              >
                Previous
              </Button>
              <span className="px-4 py-2 text-gray-400">
                Page {currentPage} of {Math.ceil(leaderboard.totalUsers / 50)}
              </span>
              <Button
                onClick={() => setCurrentPage(currentPage + 1)}
                disabled={currentPage >= Math.ceil(leaderboard.totalUsers / 50)}
                className="bg-gray-700 hover:bg-gray-600 disabled:bg-gray-800"
              >
                Next
              </Button>
            </div>
          )}
        </div>
      </div>
      <XHandleLink />
    </SafeAreaWrapper>
  )
}
