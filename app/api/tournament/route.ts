import { type NextRequest, NextResponse } from "next/server"
import { getVerifiedIdentity } from "@/lib/verified-identity"
import {
  computeTop3Payouts,
  formatPotDisplay,
  liveCycleState,
  pickCurrentCycle,
  timeRemaining,
  type CycleStanding,
} from "@/lib/tournament-cycles"
import { loadCyclePayouts, loadCycleStandings, resolveCurrentCycle } from "@/lib/tournament-cycle-store"

export const dynamic = "force-dynamic"

function publicStanding(row: CycleStanding) {
  return {
    fid: row.fid,
    username: row.username,
    displayName: row.displayName,
    pfpUrl: row.pfpUrl,
    points: row.cyclePoints,
    cyclePoints: row.cyclePoints,
    dripCount: row.dripCount,
    highScore: row.highScore,
    gamesPlayed: row.gamesPlayed,
    lastActive: row.lastEventAt,
    rank: row.rank,
  }
}

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url)
    const now = Date.now()
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1") || 1)
    const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") || "50") || 50))
    const search = (url.searchParams.get("search") || "").trim().toLowerCase()
    const metaOnly = url.searchParams.get("meta") === "1"
    const meOnly = url.searchParams.get("me") === "1"
    const cycleParam = url.searchParams.get("cycle")

    const loaded = await resolveCurrentCycle(now)
    const cycle = cycleParam
      ? loaded.cycles.find((c) => c.cycleNumber === Number(cycleParam)) || loaded.cycle
      : pickCurrentCycle(loaded.cycles, now)

    const state = liveCycleState(cycle, now)
    const countdown = timeRemaining(cycle, now)
    const potDisplay = formatPotDisplay(cycle)

    if (metaOnly) {
      return NextResponse.json(
        {
          source: loaded.source,
          cycle,
          state,
          countdown,
          potDisplay,
          payoutSplit: cycle.payoutSplit,
        },
        { headers: { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=120" } },
      )
    }

    let standings: CycleStanding[] = []
    if (state !== "upcoming") {
      try {
        standings = await loadCycleStandings(cycle)
      } catch (err) {
        const message = err instanceof Error ? err.message : "Cycle standings failed"
        return NextResponse.json(
          { error: "The Cycle board could not load. Try again.", detail: message },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        )
      }
    }
    const recorded = state === "ended" || state === "finalized" ? await loadCyclePayouts(cycle) : []
    const payouts = recorded.length ? recorded : computeTop3Payouts(standings, cycle)
    const pastCycles = loaded.cycles
      .filter((row) => Date.parse(row.endsAt) <= now)
      .map((row) => row.cycleNumber)

    let currentUser: ReturnType<typeof publicStanding> | (CycleStanding & { points: number }) | null = null
    if (meOnly) {
      const identity = await getVerifiedIdentity(request)
      if (!identity) {
        return NextResponse.json({ error: "Authentication required" }, { status: 401, headers: { "Cache-Control": "no-store" } })
      }
      let fid = identity.fid
      try {
        const { canonicalPointsFid } = await import("@/lib/canonical-points-fid")
        fid = await canonicalPointsFid(identity)
      } catch {
        fid = identity.fid
      }
      const own = standings.find((row) => row.fid === fid) || null
      currentUser = own ? ({ ...publicStanding(own), isCurrentUser: true } as any) : null
      return NextResponse.json({ currentUser }, { headers: { "Cache-Control": "private, no-store" } })
    }

    const filtered = search
      ? standings.filter(
          (row) =>
            String(row.fid) === search ||
            row.username.toLowerCase().includes(search) ||
            row.displayName.toLowerCase().includes(search),
        )
      : standings
    const start = (page - 1) * limit
    const users = filtered.slice(start, start + limit).map(publicStanding)

    return NextResponse.json(
      {
        source: loaded.source,
        cycle,
        state,
        countdown,
        potDisplay,
        payouts,
        pastCycles,
        users,
        totalUsers: standings.length,
        totalMatches: filtered.length,
        lastUpdated: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=120" } },
    )
  } catch (err) {
    console.error("[tournament] fallback:", err)
    const { fallbackTournamentPayload } = await import("@/lib/tournament-cycles")
    const fallback = fallbackTournamentPayload()
    return NextResponse.json({
      ...fallback,
      lastUpdated: new Date().toISOString(),
    })
  }
}
