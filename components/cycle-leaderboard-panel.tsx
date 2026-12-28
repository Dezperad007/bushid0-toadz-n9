"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { UserIdentity } from "@/components/user-identity"
import { DropletIcon } from "@/components/leaderboard-icons"
import { LeaderboardRankBadge } from "@/components/leaderboard-rank-badge"
import { CycleShareButton } from "@/components/cycle-share-button"
import { authFetch } from "@/lib/auth-fetch"
import {
  cycleDisplayName,
  cycleReminderArtVariant,
  cycleVirtue,
  defaultCycle1,
  formatCycleDateRange,
  formatPotDisplay,
  liveCycleState,
  timeRemaining,
  type CyclePayoutShare,
  type TournamentCycle,
} from "@/lib/tournament-cycles"
import { cycleShareEventForState } from "@/lib/cycle-share"

type CycleUser = {
  fid: number
  username: string
  displayName: string
  pfpUrl?: string
  points: number
  cyclePoints?: number
  dripCount?: number
  highScore?: number
  gamesPlayed?: number
  rank: number
  isCurrentUser?: boolean
}

type CycleBoard = {
  cycle: TournamentCycle
  state: string
  countdown: { display: string }
  potDisplay: string
  payouts: CyclePayoutShare[]
  users: CycleUser[]
  totalUsers: number
  source: string
}

const FALLBACK_PAYOUTS: CyclePayoutShare[] = [
  { rank: 1, sharePct: 50, payoutLabel: "50% of the Toad Hoard", displayName: null, cyclePoints: 0, dripCount: 0, fid: null, payoutAmount: null },
  { rank: 2, sharePct: 30, payoutLabel: "30% of the Toad Hoard", displayName: null, cyclePoints: 0, dripCount: 0, fid: null, payoutAmount: null },
  { rank: 3, sharePct: 20, payoutLabel: "20% of the Toad Hoard", displayName: null, cyclePoints: 0, dripCount: 0, fid: null, payoutAmount: null },
]

export function CycleLeaderboardPanel({
  sdk,
  isLoggedIn,
  currentFid,
}: {
  sdk: unknown
  isLoggedIn: boolean
  currentFid: number | null
}) {
  const fallback = useMemo(() => defaultCycle1(), [])
  const [board, setBoard] = useState<CycleBoard | null>(null)
  const [own, setOwn] = useState<CycleUser | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [clockReady, setClockReady] = useState(false)
  const seq = useRef(0)

  const load = useCallback(async () => {
    const n = ++seq.current
    try {
      setLoading(true)
      const [pub, me] = await Promise.all([
        fetch("/api/tournament?cycle=1&limit=50").then(async (r) => {
          if (!r.ok) throw new Error(`Cycle board failed: ${r.status}`)
          return r.json()
        }),
        isLoggedIn
          ? authFetch(sdk as any, "/api/tournament?cycle=1&me=1")
              .then(async (r) => (r.ok ? ((await r.json())?.currentUser as CycleUser | null) : null))
              .catch(() => null)
          : Promise.resolve(null),
      ])
      if (n !== seq.current) return
      setBoard(pub)
      setOwn(me)
      setError(null)
    } catch (err) {
      if (n !== seq.current) return
      setError(err instanceof Error ? err.message : "Failed to load Cycle 1 Gi")
      setBoard({
        cycle: fallback,
        state: liveCycleState(fallback),
        countdown: timeRemaining(fallback),
        potDisplay: formatPotDisplay(fallback),
        payouts: [],
        users: [],
        totalUsers: 0,
        source: "builtin-fallback",
      })
    } finally {
      if (n === seq.current) setLoading(false)
    }
  }, [fallback, isLoggedIn, sdk])

  useEffect(() => {
    setClockReady(true)
  }, [])

  useEffect(() => {
    void load()
  }, [load, currentFid])

  useEffect(() => {
    if (!board?.cycle) return
    const t = window.setInterval(() => {
      setBoard((prev) => (prev ? { ...prev, countdown: timeRemaining(prev.cycle), state: liveCycleState(prev.cycle) } : prev))
    }, 1000)
    return () => window.clearInterval(t)
  }, [board?.cycle])

  const cycle = board?.cycle || fallback
  const state = board?.state || liveCycleState(cycle)
  const countdown = board?.countdown || timeRemaining(cycle)
  const potDisplay = board?.potDisplay || formatPotDisplay(cycle)
  const payouts = board?.payouts?.length ? board.payouts : FALLBACK_PAYOUTS
  const statusLabel = state === "upcoming" ? "Upcoming" : state === "active" ? "Live" : "Sealed"

  return (
    <div className="space-y-4 overflow-x-hidden">
      <section className="rounded-2xl border border-[#e0b23a]/35 bg-[#001F3F]/90 p-3 sm:p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10px] uppercase tracking-[0.28em] text-[#e0b23a]">{cycleDisplayName(cycle.cycleNumber)} · of 7</p>
              <span className="rounded-full border border-[#e0b23a]/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#fff1b8]">
                {statusLabel}
              </span>
            </div>
            <h2 className="mt-1 font-serif text-xl font-bold text-white sm:text-2xl">{cycleDisplayName(cycle.cycleNumber)}</h2>
            <p className="mt-0.5 text-xs text-sky-100/60">{cycleVirtue(cycle.cycleNumber).name} · {cycleVirtue(cycle.cycleNumber).meaning}</p>
            <p className="mt-1 text-xs text-sky-100/65 sm:text-sm">
              {formatCycleDateRange(cycle)}
              <span className="mx-1.5 text-[#e0b23a]/50">·</span>
              <span className="tabular-nums text-[#e0b23a]" suppressHydrationWarning>
                {state === "upcoming" ? "Starts in" : state === "active" ? "Seals in" : "Sealed"}{" "}
                {clockReady ? countdown.display : "…"}
              </span>
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[10px] uppercase tracking-wide text-sky-100/50">Toad Hoard</p>
            <p className="text-base font-bold tabular-nums text-[#e0b23a] sm:text-lg">{potDisplay}</p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {payouts.map((p) => (
            <div
              key={p.rank}
              className={`min-h-11 rounded-xl border px-2 py-2 text-center ${
                p.rank === 1
                  ? "border-[#e0b23a]/70 bg-[#e0b23a]/12"
                  : p.rank === 2
                    ? "border-slate-300/40 bg-slate-300/8"
                    : "border-amber-700/50 bg-amber-800/15"
              }`}
            >
              <p className="text-[10px] uppercase tracking-wide text-sky-100/55">{p.rank === 1 ? "1st" : p.rank === 2 ? "2nd" : "3rd"}</p>
              <p className="text-base font-bold tabular-nums text-[#e0b23a]">{p.sharePct}%</p>
            </div>
          ))}
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-relaxed text-sky-100/65">
            Play Super Toby, stack points, claim drips. Top 3 split the Toad Hoard 50% / 30% / 20%.
          </p>
          <CycleShareButton
            cycleNumber={cycle.cycleNumber}
            event={cycleShareEventForState(state)}
            art={
              cycleShareEventForState(state) === "reminder"
                ? cycleReminderArtVariant(cycle.cycleNumber, { startsAt: cycle.startsAt })
                : undefined
            }
            className="w-full sm:w-auto"
          />
        </div>
      </section>

      {own && (
        <div className="glow-pulse rounded-2xl border-2 border-[#e0b23a] bg-[#e0b23a]/10 p-3 sm:p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-sky-100/60">Your {cycleDisplayName(cycle.cycleNumber)} rank</p>
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <LeaderboardRankBadge rank={own.rank} isSelf />
              <UserIdentity fid={own.fid} username={own.username} displayName={own.displayName} pfpUrl={own.pfpUrl} size="md" />
            </div>
            <div className="shrink-0 text-right">
              <div className="text-xl font-bold tabular-nums text-[#e0b23a]">{(own.points ?? own.cyclePoints ?? 0).toLocaleString()}</div>
              <div className="text-xs text-gray-400">{(own.dripCount ?? 0).toLocaleString()} drips</div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-400/50 bg-[#001F3F] px-3 py-2 text-sm text-red-200">
          {error}
          <button type="button" onClick={() => void load()} className="ml-3 min-h-11 font-semibold text-[#e0b23a]">
            Try again
          </button>
        </div>
      )}

      {loading && !board?.users.length ? (
        <p className="py-8 text-center text-sky-100/60">Loading {cycleDisplayName(cycle.cycleNumber)} standings…</p>
      ) : board && board.users.length > 0 ? (
        <ol className="space-y-3" aria-label={`${cycleDisplayName(cycle.cycleNumber)} rankings`}>
          {board.users.map((user) => {
            const isSelf = !!(user.isCurrentUser || (currentFid && user.fid === currentFid) || (own && own.fid === user.fid))
            return (
              <li
                key={`${user.fid}-${user.rank}`}
                className={`rounded-2xl border bg-[#001F3F]/90 p-3 sm:p-4 ${
                  isSelf
                    ? "border-[#e0b23a] bg-[#e0b23a]/5"
                    : user.rank === 1
                      ? "border-[#e0b23a] bg-gradient-to-r from-[#e0b23a]/15 to-[#001F3F]"
                      : user.rank === 2
                        ? "border-slate-300/70 bg-gradient-to-r from-slate-300/10 to-[#001F3F]"
                        : user.rank === 3
                          ? "border-amber-700 bg-gradient-to-r from-amber-700/15 to-[#001F3F]"
                          : "border-[#e0b23a]/25"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <LeaderboardRankBadge rank={user.rank} isSelf={isSelf} />
                    <UserIdentity fid={user.fid} username={user.username} displayName={user.displayName} pfpUrl={user.pfpUrl} size="md" />
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-lg font-bold tabular-nums text-[#e0b23a]">{(user.points ?? 0).toLocaleString()}</div>
                    <div className="text-xs text-gray-400">cycle points</div>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#e0b23a]/20 pt-3 text-center text-sm">
                  <div>
                    <div className="font-semibold tabular-nums text-sky-300">{(user.highScore ?? 0).toLocaleString()}</div>
                    <div className="text-xs text-gray-400">High Score</div>
                  </div>
                  <div>
                    <div className="font-semibold tabular-nums text-sky-300">{(user.gamesPlayed ?? 0).toLocaleString()}</div>
                    <div className="text-xs text-gray-400">Games</div>
                  </div>
                  <div>
                    <div className="font-semibold tabular-nums text-[#e0b23a]">{(user.dripCount ?? 0).toLocaleString()}</div>
                    <div className="flex items-center justify-center gap-1 text-xs text-gray-400">
                      <DropletIcon size={13} className="text-[#e0b23a]" /> Drips
                    </div>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      ) : (
        <div className="rounded-2xl border border-dashed border-[#e0b23a]/40 py-10 text-center">
          <div className="text-lg font-semibold">{state === "upcoming" ? "the pond is gathering" : "the pond is quiet"}</div>
          <p className="mt-2 px-4 text-sm text-sky-100/60">
            {state === "upcoming"
              ? `${cycleDisplayName(cycle.cycleNumber)} standings open when the mist parts.`
              : "Play Super Toby, earn points, and claim drips to take a rank."}
          </p>
        </div>
      )}
    </div>
  )
}
