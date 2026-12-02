/** Public leaderboard rows carry no wallets, holdings or claims; only the verified own row does. */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { PRIVATE_LEADERBOARD_FIELDS, toPublicLeaderboardRow } from "../lib/leaderboard-privacy.ts"

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

test("toPublicLeaderboardRow strips every private field", () => {
  const row = {
    fid: 7, username: "toad", displayName: "Toad", pfpUrl: "https://x/p.png", points: 10, rank: 1,
    lastActive: "2026-11-30T00:00:00Z", streakDays: 2, gamesPlayed: 3, totalScore: 4, highScore: 5,
    treasuresFound: 6, timePlayedMinutes: 7, items: 1, isCurrentUser: false,
    walletAddress: "0xabc", custodyAddress: "0xdef", tobyHoldings: 9, claimedTokens: 8, transactions: 1,
    activities: 2, availablePoints: 3,
  }
  const pub = toPublicLeaderboardRow(row)
  for (const k of PRIVATE_LEADERBOARD_FIELDS) assert.equal(k in pub, false, `${k} leaked`)
  assert.equal(pub.username, "toad")
  assert.equal(pub.points, 10)
  assert.equal(pub.rank, 1)
})

test("route: public rows sanitized, identity never from query params, me=1 requires auth, no shared cache", () => {
  const route = read("app/api/leaderboard/route.ts")
  assert.match(route, /finalSortedUsers\.map\(\(u\) => toPublicLeaderboardRow\(u\)\)/)
  assert.match(route, /if \(trusted\) \{\s*currentFid = searchParams\.get\("currentFid"\)/)
  assert.match(route, /const identity = await getVerifiedIdentity\(request\)/)
  assert.match(route, /currentUser: trusted \? currentUserData : null/)
  assert.match(route, /if \(u\.searchParams\.get\("me"\) === "1" \|\| isInternalRequest\(request\)\) return computeLeaderboard\(request\)/)
})

test("leaderboard page uses the public board plus a verified ?me=1 request", () => {
  const page = read("app/leaderboard/page.tsx")
  assert.doesNotMatch(page, /currentWallet: currentWalletAddress/)
  assert.match(page, /authFetch\(sdk, `\/api\/leaderboard\?\$\{params\}&me=1`\)/)
  assert.doesNotMatch(page, /user\.walletAddress\?\.toLowerCase\(\) === currentWalletAddress/)
  assert.doesNotMatch(page, /\/api\/resolve-identity/)
})

test("agent leaderboard calls are trusted in-process calls keyed on the verified identity", () => {
  const agent = read("app/api/toad-agent/route.ts")
  assert.equal((agent.match(/\{ headers: internalAuthHeaders\(\) \}/g) || []).length, 2)
  assert.doesNotMatch(agent, /api\/leaderboard\?limit=[^`]*currentWallet=\$\{walletAddress\}/)
})
