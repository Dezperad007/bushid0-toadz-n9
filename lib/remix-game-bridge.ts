/**
 * Super Toby score bridge.
 *
 * The updated Remix game talks to its parent frame with the documented Remix
 * SDK envelope: `{ type: "game_event", event: { type, data } }`. The public
 * remix.gg embed is that parent, and it does not forward those events to the
 * site that iframes remix.gg. Bushido therefore hosts the playable game frame
 * itself, answers the SDK handshake, and reads `game_over` / `save_score`.
 *
 * Older custom payloads (`supertoby_score`, flat `{ score }`) are still
 * accepted so a later Remix republish cannot silently drop runs again.
 *
 * No server imports: tests load this file directly.
 */

export const REMIX_EMBED_URL = "https://remix.gg/g/3BHad0pbcIn1?embed=1"
export const REMIX_GAME_PAGE_URL = "https://remix.gg/g/3BHad0pbcIn1"

const SCORE_EVENT_TYPES = new Set([
  "game_over",
  "gameover",
  "game_end",
  "gameended",
  "supertoby_score",
  "score",
  "final_score",
  "save_score",
])

export type RemixScoreReport = {
  score: number
  treasures: number
  eventType: string
}

export function isRemixMessageOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase()
    return host === "remix.gg" || host.endsWith(".remix.gg")
  } catch {
    return false
  }
}

export function isAllowedGameFrameUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "https:") return false
    const host = parsed.hostname.toLowerCase()
    return host === "remix.gg" || host.endsWith(".remix.gg")
  } catch {
    return false
  }
}

/** Pull the playable game-frame URL out of the public Remix embed document. */
export function extractGameFrameUrl(embedHtml: string): string | null {
  if (!embedHtml) return null
  const decoded = embedHtml.replace(/\\u0026/gi, "&").replace(/\\\//g, "/")
  const plain = decoded.match(/https:\/\/[a-z0-9.-]+\.games\.remix\.gg\/versions\/[^\s"'<>\\]+/i)
  if (plain && isAllowedGameFrameUrl(plain[0])) return plain[0]

  const encoded = decoded.match(/https%3A%2F%2F[a-z0-9.-]+\.games\.remix\.gg%2Fversions%2F.*?(?=%22|"|'|\\|,|\s|$)/i)
  if (!encoded) return null
  try {
    const url = decodeURIComponent(encoded[0])
    return isAllowedGameFrameUrl(url) ? url : null
  } catch {
    return null
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function firstNumber(record: Record<string, unknown> | null, keys: string[]): number | null {
  if (!record) return null
  for (const key of keys) {
    const n = readNumber(record[key])
    if (n !== null) return n
  }
  return null
}

/**
 * Read a finished-run score from a Remix or legacy host message.
 * Returns null when the payload is not a score report.
 */
export function parseRemixScoreMessage(payload: unknown): RemixScoreReport | null {
  if (typeof payload === "string") {
    try {
      return parseRemixScoreMessage(JSON.parse(payload))
    } catch {
      return null
    }
  }

  const root = asRecord(payload)
  if (!root) return null

  const envelope = asRecord(root.event)
  const eventType = String(envelope?.type || root.type || root.event || root.name || "").toLowerCase()
  const eventData = asRecord(envelope?.data) || asRecord(root.data) || root

  const score =
    firstNumber(eventData, ["score", "points", "finalScore", "final_score", "scoreValue"]) ??
    firstNumber(root, ["score", "points", "finalScore", "final_score", "scoreValue"])
  const treasures =
    firstNumber(eventData, ["treasures", "coins", "collected", "gems", "taboshi", "chests"]) ??
    firstNumber(root, ["treasures", "coins", "collected", "gems", "taboshi", "chests"]) ??
    0

  const isScoreEvent = SCORE_EVENT_TYPES.has(eventType)
  const looksLikeScore = score !== null && (isScoreEvent || eventType === "" || eventType === "game_event")
  if (!looksLikeScore || score === null || score < 0) return null

  return {
    score: Math.round(score),
    treasures: Math.max(0, Math.round(treasures)),
    eventType: eventType || "score",
  }
}

export function isRemixReadyMessage(payload: unknown): boolean {
  const root = asRecord(payload)
  if (!root) return false
  if (String(root.type || "").toLowerCase() === "ready") return true
  const envelope = asRecord(root.event)
  return String(root.type || "").toLowerCase() === "game_event" && String(envelope?.type || "").toLowerCase() === "ready"
}

export function remixGameInfoMessage() {
  return {
    type: "game_event",
    event: {
      type: "game_info",
      data: {
        player: { id: "guest", name: "Guest", purchasedItems: [] as string[] },
        players: [{ id: "guest", name: "Guest" }],
        viewContext: "full_screen",
        contentSafeAreaInset: { top: 0, right: 0, bottom: 0, left: 0 },
        initialGameState: null,
      },
    },
  }
}

export function remixPlayAgainMessage() {
  return {
    type: "game_event",
    event: { type: "play_again", data: {} },
  }
}

export type PendingScore = {
  score: number
  treasures: number
}

/** One finished-run report. A second message for the same run is a duplicate. */
export type RunScoreGate = {
  report: RemixScoreReport | null
}

export function createRunScoreGate(): RunScoreGate {
  return { report: null }
}

export function resetRunScoreGate(gate: RunScoreGate): void {
  gate.report = null
}

function richerScoreReport(current: RemixScoreReport, incoming: RemixScoreReport): RemixScoreReport {
  if (incoming.treasures > current.treasures) {
    return { score: incoming.score, treasures: incoming.treasures, eventType: incoming.eventType }
  }
  return current
}

/**
 * Keep the first score report for a run. A back-to-back `supertoby_score` and
 * `game_over` pair is one run: the duplicate is not submitted again, and a
 * report with no treasures cannot replace a report that already counted them.
 */
export function acceptRunScoreReport(
  gate: RunScoreGate,
  incoming: RemixScoreReport,
): { duplicate: boolean; report: RemixScoreReport } {
  if (!gate.report) {
    gate.report = incoming
    return { duplicate: false, report: incoming }
  }
  gate.report = richerScoreReport(gate.report, incoming)
  return { duplicate: true, report: gate.report }
}

/** A later score with fewer treasures must not wipe a pending chest count. */
export function mergePendingScore(current: PendingScore | null, incoming: PendingScore): PendingScore {
  if (!current) return { score: incoming.score, treasures: incoming.treasures }
  if (incoming.treasures < current.treasures) {
    return { score: current.score, treasures: current.treasures }
  }
  return { score: incoming.score, treasures: incoming.treasures }
}
