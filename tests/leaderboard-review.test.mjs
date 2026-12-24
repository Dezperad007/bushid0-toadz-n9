/** Leaderboard review fixes: safe search, real ranks, formatting, streaks, page behaviour. */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { parseLeaderboardSearch, searchOrFilter } from "../lib/leaderboard-search.ts"
import { formatLastActive, formatPlayTime, liveStreakDays } from "../lib/leaderboard-format.ts"

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

test("search: FIDs, @handles and PostgREST syntax", () => {
  assert.deepEqual(parseLeaderboardSearch("901823"), { kind: "fid", fid: 901823 })
  assert.deepEqual(parseLeaderboardSearch("@dezperad0"), { kind: "text", text: "dezperad0" })
  assert.deepEqual(parseLeaderboardSearch("123abc"), { kind: "text", text: "123abc" })
  assert.deepEqual(parseLeaderboardSearch("a,b(c)"), { kind: "text", text: "a b c" })
  assert.equal(parseLeaderboardSearch("  ,() "), null)
  assert.equal(parseLeaderboardSearch(""), null)
  assert.equal(parseLeaderboardSearch("x".repeat(80)).text.length, 40)
  const f = searchOrFilter("x.base.eth")
  assert.match(f, /^username\.ilike\."%x\.base\.eth%",display_name\.ilike\."%x\.base\.eth%",custom_display_name\.ilike\."%x\.base\.eth%"$/)
})

test("format helpers", () => {
  const now = Date.parse("2026-11-30T12:00:00Z")
  assert.equal(formatLastActive(null, now), "—")
  assert.equal(formatLastActive("nope", now), "—")
  assert.equal(formatLastActive("2026-11-30T11:58:00Z", now), "just now")
  assert.equal(formatLastActive("2026-11-30T11:20:00Z", now), "40m ago")
  assert.equal(formatLastActive("2026-11-30T07:00:00Z", now), "5h ago")
  assert.equal(formatLastActive("2026-11-27T12:00:00Z", now), "3d ago")
  assert.equal(formatPlayTime(undefined), "0m")
  assert.equal(formatPlayTime(600), "10h")
  assert.equal(formatPlayTime(605), "10h 5m")
  assert.equal(liveStreakDays(4, "2026-11-29T13:00:00Z", now), 4)
  assert.equal(liveStreakDays(3, "2026-10-04T04:56:30Z", now), 0, "stale streak hidden")
  assert.equal(liveStreakDays(0, "2026-11-30T11:00:00Z", now), 0)
})

test("route: filtered count, stable tie order, real ranks for search and pinned row, no blocking writes", () => {
  const route = read("app/api/leaderboard/route.ts")
  assert.match(route, /parseLeaderboardSearch\(search\)/)
  assert.doesNotMatch(route, /query\.or\(`username\.ilike\.%\$\{search\}%/)
  assert.match(route, /totalMatches: matchCount/)
  assert.match(route, /totalPages: Math\.ceil\(matchCount \/ limit\)/)
  assert.match(route, /\.order\("fid", \{ ascending: true \}\)/)
  assert.match(route, /const rank = await boardRank\(currentUser\)/)
  assert.match(route, /rank: searchRanks\?\.\[index\] \?\? startIndex \+ index \+ 1/)
  assert.doesNotMatch(route, /await supabase\.from\('user_profiles'\)\.update\(updateData\)/)
  assert.match(route, /after\(flush\)/)
})

test("page: debounced search, stale responses dropped, inline error, safe Back, no third-party avatars", () => {
  const page = read("app/leaderboard/page.tsx")
  assert.match(page, /setTimeout\(\(\) => \{\s*setSearchTerm\(next\)/)
  assert.match(page, /if \(seq !== requestSeq\.current\) return/)
  assert.match(page, /if \(error && !leaderboard\)/)
  assert.match(read("components/app-chrome.tsx"), /href="\/"/)
  assert.match(read("app/layout.tsx"), /<AppChrome \/>/)
  assert.doesNotMatch(page, /dicebear/)
  assert.doesNotMatch(page, /ranked by points, scores and patience/)
  assert.match(page, /prefers-reduced-motion/)
  assert.match(page, /totalMatches > 50/)
})

test("identity: '!fid' and generated user<fid> are not shown as handles", () => {
  const ui = read("components/user-identity.tsx")
  assert.match(ui, /!handle\.startsWith\("!"\)/)
})
