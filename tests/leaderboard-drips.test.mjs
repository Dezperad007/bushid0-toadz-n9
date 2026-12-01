/** Drips: a public claim count per profile plus a board-wide total, from the column every claim bumps. */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { toPublicLeaderboardRow, PUBLIC_LEADERBOARD_FIELDS } from "../lib/leaderboard-privacy.ts"
import { getLeaderboardTotals, resetLeaderboardTotalsCache, sumTotals, TOTALS_PAGE_SIZE } from "../lib/leaderboard-totals.ts"

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

function fakeClient(rows, calls = []) {
  return {
    from(table) {
      return {
        select(cols, opts) {
          return {
            range(from, to) {
              calls.push({ table, cols, from, to, opts })
              return Promise.resolve({ data: rows.slice(from, to + 1), error: null, count: opts?.count ? rows.length : null })
            },
          }
        },
      }
    },
  }
}

test("dripCount is public; amounts, wallets and tx details are not", () => {
  assert.ok(PUBLIC_LEADERBOARD_FIELDS.includes("dripCount"))
  const pub = toPublicLeaderboardRow({ fid: 1, dripCount: 4, claimedTokens: 4, walletAddress: "0xabc", transactions: 2 })
  assert.equal(pub.dripCount, 4)
  for (const k of ["claimedTokens", "walletAddress", "transactions"]) assert.equal(k in pub, false)
})

test("sumTotals ignores nulls and negatives", () => {
  assert.deepEqual(sumTotals([{ claimed_tokens: 3, games_played: 2 }, { claimed_tokens: null }, { claimed_tokens: -1, games_played: 5 }]), {
    drips: 3,
    gamesPlayed: 7,
  })
})

test("getLeaderboardTotals pages through every profile and caches", async () => {
  resetLeaderboardTotalsCache()
  const rows = Array.from({ length: TOTALS_PAGE_SIZE * 2 + 5 }, () => ({ claimed_tokens: 1, games_played: 2 }))
  const calls = []
  let t = 0
  const totals = await getLeaderboardTotals(fakeClient(rows, calls), () => t)
  assert.deepEqual(totals, { drips: rows.length, gamesPlayed: rows.length * 2 })
  assert.equal(calls.length, 3)
  assert.equal(calls[0].table, "user_profiles")
  assert.equal(calls[0].cols, "claimed_tokens, games_played")
  assert.deepEqual(calls[0].opts, { count: "exact" }, "first page carries the row count")
  t = 30_000
  await getLeaderboardTotals(fakeClient(rows, calls), () => t)
  assert.equal(calls.length, 3, "served from cache")
  resetLeaderboardTotalsCache()
})

test("cards and total both read user_profiles.claimed_tokens, the column the claim route bumps", () => {
  const claim = read("app/api/auth/claim/route.ts")
  assert.match(claim, /claimed_tokens: \(user\.claimed_tokens \|\| 0\) \+ 1/)
  const route = read("app/api/leaderboard/route.ts")
  assert.equal((route.match(/dripCount: (user|currentUser)\.claimed_tokens \|\| 0/g) || []).length, 3)
  assert.match(route, /getLeaderboardTotals\(supabase as any\)/)
  assert.match(route, /^      totals,$/m)
})

test("leaderboard header shows only Active Toadz, Games Played and Drips", () => {
  const page = read("app/leaderboard/page.tsx")
  for (const label of ["Active Toadz", "Games Played", "Drips", "<ToadIcon", "<ControllerIcon", "<DropletIcon"]) assert.ok(page.includes(label), label)
  for (const gone of ["Active Warriors", "Total Points", "Avg Score"]) assert.equal(page.includes(gone), false, gone)
  assert.match(page, /grid grid-cols-3 divide-x/)
  for (const emoji of ["🐸 Active", "🎮", "💧"]) assert.equal(page.includes(emoji), false, `emoji ${emoji} replaced by icons`)
  assert.doesNotMatch(page, /tracker|\bdice\b|\broll\b|🎲/i)
})
