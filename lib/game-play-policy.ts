/**
 * Super Toby play rewards and anti-abuse limits.
 *
 * The Remix iframe reports a score over postMessage, so the client cannot be
 * trusted. The server only credits a run that belongs to an open play session,
 * lasted long enough, and stays inside these caps. Points land on
 * total_points (leaderboard rank) and available_points (claimable).
 *
 * No imports: tests load this file directly.
 */

export const GAME_PLAY_RULES = {
  /** Shortest run the server will treat as a finished game. */
  minSessionSeconds: 15,
  /** Open sessions older than this are expired and cannot submit a score. */
  maxSessionSeconds: 45 * 60,
  /** Highest single-run score accepted. Live high scores top out near 154k. */
  maxScore: 250_000,
  /** Highest treasure count accepted for one run. */
  maxTreasures: 250,
  /**
   * Plausibility ceilings derived from real Super Toby runs (real players top
   * out around ~280 score/sec and ~1.2 treasures/sec; 2.3x+ headroom keeps legit
   * high-skill play unaffected while blocking scripted score injection).
   */
  maxScorePerSecond: 650,
  maxTreasuresPerSecond: 3,
  /** Minimum cooldown between consecutive scored run submissions. */
  minCooldownBetweenRunsSeconds: 10,
  /** Largest play-time delta accepted in one save. The client saves every 15s. */
  maxPlayDeltaSeconds: 30,
  maxScoredGamesPerHour: 8,
  maxScoredGamesPerDay: 16,
  /** Claimable points from Super Toby in one UTC day. */
  dailyPointsCap: 150,
  /** Awarded when a validated run finishes with a score of at least 1. */
  basePoints: 15,
  scorePerPoint: 1_000,
  maxScoreBonus: 40,
  treasuresPerPoint: 10,
  maxTreasureBonus: 10,
} as const

export type GameScoreInput = {
  score: unknown
  treasures?: unknown
}

export type ParsedGameScore = {
  score: number
  treasures: number
}

export function parseGameScore(input: GameScoreInput): ParsedGameScore | { error: string } {
  const score = Number(input.score)
  if (!Number.isFinite(score) || !Number.isInteger(score) || score < 0) {
    return { error: "Score must be a whole number of 0 or more." }
  }
  if (score > GAME_PLAY_RULES.maxScore) {
    return { error: "Score is above the allowed maximum for one run." }
  }

  const rawTreasures = input.treasures == null ? 0 : Number(input.treasures)
  if (!Number.isFinite(rawTreasures) || !Number.isInteger(rawTreasures) || rawTreasures < 0) {
    return { error: "Treasures must be a whole number of 0 or more." }
  }
  if (rawTreasures > GAME_PLAY_RULES.maxTreasures) {
    return { error: "Treasure count is above the allowed maximum for one run." }
  }

  return { score, treasures: rawTreasures }
}

export function sessionAgeSeconds(startedAt: string | number | Date, now = Date.now()): number {
  const started = new Date(startedAt).getTime()
  if (!Number.isFinite(started)) return 0
  return Math.max(0, Math.floor((now - started) / 1000))
}

export function sessionIsOpen(startedAt: string | number | Date, now = Date.now()): boolean {
  const age = sessionAgeSeconds(startedAt, now)
  return age >= GAME_PLAY_RULES.minSessionSeconds && age <= GAME_PLAY_RULES.maxSessionSeconds
}

/**
 * Server-side plausibility check: ensures score and treasures are physically
 * reachable within the server-measured run duration.
 */
export function validateRunPlausibility(
  parsed: ParsedGameScore,
  durationSeconds: number,
): { ok: true } | { ok: false; error: string } {
  if (!Number.isFinite(durationSeconds) || durationSeconds < GAME_PLAY_RULES.minSessionSeconds) {
    return {
      ok: false,
      error: `Keep playing for at least ${GAME_PLAY_RULES.minSessionSeconds} seconds before a score can save.`,
    }
  }
  if (durationSeconds > GAME_PLAY_RULES.maxSessionSeconds) {
    return { ok: false, error: "This play session expired. Start a new run." }
  }
  const maxPlausibleScore = Math.ceil(durationSeconds * GAME_PLAY_RULES.maxScorePerSecond)
  if (parsed.score > maxPlausibleScore) {
    return {
      ok: false,
      error: "Score could not be verified for this run duration.",
    }
  }
  const maxPlausibleTreasures = Math.ceil(durationSeconds * GAME_PLAY_RULES.maxTreasuresPerSecond)
  if (parsed.treasures > maxPlausibleTreasures) {
    return {
      ok: false,
      error: "Treasure count could not be verified for this run duration.",
    }
  }
  return { ok: true }
}

/** A run counts toward Games Played when it lasted long enough and actually played. */
export function isCompletedRun(parsed: ParsedGameScore, durationSeconds: number): boolean {
  if (durationSeconds < GAME_PLAY_RULES.minSessionSeconds) return false
  if (durationSeconds > GAME_PLAY_RULES.maxSessionSeconds) return false
  return parsed.score >= 1 || parsed.treasures >= 1 || durationSeconds >= 45
}

export function pointsForRun(parsed: ParsedGameScore): number {
  if (parsed.score < 1) return 0
  const scoreBonus = Math.min(
    GAME_PLAY_RULES.maxScoreBonus,
    Math.floor(parsed.score / GAME_PLAY_RULES.scorePerPoint),
  )
  const treasureBonus = Math.min(
    GAME_PLAY_RULES.maxTreasureBonus,
    Math.floor(parsed.treasures / GAME_PLAY_RULES.treasuresPerPoint),
  )
  return GAME_PLAY_RULES.basePoints + scoreBonus + treasureBonus
}

export function clampPlayDelta(seconds: unknown): number {
  const n = Number(seconds)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(GAME_PLAY_RULES.maxPlayDeltaSeconds, Math.round(n))
}

export function pointsAfterDailyCap(earnedToday: number, requested: number): number {
  const remaining = Math.max(0, GAME_PLAY_RULES.dailyPointsCap - Math.max(0, earnedToday))
  return Math.max(0, Math.min(requested, remaining))
}

export const GAME_PLAY_RULE_LINES = [
  "Finish a signed-in run of at least 15 seconds to record a game.",
  "A scored run awards 15 points, plus 1 point per 1,000 score (up to 40) and 1 point per 10 treasures (up to 10).",
  "Game points add to leaderboard rank and to claimable points. Claims still use the usual wallet signature.",
  "Daily cap: 150 game points, 16 scored games, and 8 scored games per hour.",
  "Scores above 250,000 or treasure counts above 250 in one run are rejected.",
] as const
