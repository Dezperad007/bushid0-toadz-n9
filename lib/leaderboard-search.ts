/**
 * Leaderboard search input -> a safe Supabase filter. The text goes inside a PostgREST
 * `or=(...)` expression, where commas and parentheses are syntax: unescaped they turned
 * a search like "a,b" into a 500. No imports: tests load this file directly.
 */

export type LeaderboardSearch = { kind: "fid"; fid: number } | { kind: "text"; text: string } | null

export const SEARCH_MAX_LEN = 40

export function parseLeaderboardSearch(raw: string | null | undefined): LeaderboardSearch {
  const trimmed = (raw ?? "").trim().replace(/^@/, "")
  if (!trimmed) return null
  if (/^\d{1,10}$/.test(trimmed)) return { kind: "fid", fid: Number(trimmed) }
  // Keep letters, numbers, spaces and the few symbols names use; drop PostgREST/LIKE syntax.
  const text = trimmed
    .replace(/[,()"\\%*:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SEARCH_MAX_LEN)
  return text ? { kind: "text", text } : null
}

/** PostgREST `or` expression over the name columns, values double-quoted so dots stay literal. */
export function searchOrFilter(text: string): string {
  const v = `"%${text}%"`
  return [`username.ilike.${v}`, `display_name.ilike.${v}`, `custom_display_name.ilike.${v}`].join(",")
}
