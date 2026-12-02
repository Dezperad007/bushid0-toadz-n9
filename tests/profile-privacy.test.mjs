/** Private profile/identity/points lookups require a verified session. The public leaderboard is unchanged. */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

test("resolve-identity requires a verified caller and is rate limited", () => {
  const src = read("app/api/resolve-identity/route.ts")
  assert.match(src, /limitRoute\(request, "resolve-identity"\)/)
  assert.match(src, /getVerifiedIdentity\(request\)/)
  assert.match(src, /Authentication required/)
  assert.doesNotMatch(src, /searchParams\.get\("wallet"\)/)
  assert.doesNotMatch(src, /\.filter\("wallet_address", "ilike", wallet\)/)
})

test("get-profile requires a verified caller, escapes ilike, and is rate limited", () => {
  const src = read("app/api/get-profile/route.ts")
  assert.match(src, /limitRoute\(request, "get-profile"\)/)
  assert.match(src, /getVerifiedIdentity\(request\)/)
  assert.match(src, /escapeIlikeExact/)
  assert.match(src, /Authentication required/)
  assert.doesNotMatch(src, /searchParams\.get\("fid"\)/)
})

test("points-system GET is internal-only so unauthenticated callers cannot getOrCreate or read activity", () => {
  const src = read("app/api/points-system/route.ts")
  const get = src.slice(src.indexOf("export async function GET"), src.indexOf("export async function POST"))
  assert.match(get, /if \(!isInternalRequest\(request\)\)/)
  assert.ok(get.indexOf("isInternalRequest") < get.indexOf("getOrCreateUser"))
  assert.ok(get.indexOf("isInternalRequest") < get.indexOf("generate-referral"))
  assert.ok(get.indexOf("isInternalRequest") < get.indexOf("getActivities"))
})

test("auth/points GET is pinned to the verified self and ignores query fid/wallet", () => {
  const src = read("app/api/auth/points/route.ts")
  const get = src.slice(src.indexOf("export async function GET"), src.indexOf("export async function POST"))
  assert.match(get, /getVerifiedIdentity\(request\)/)
  assert.match(get, /Authentication required/)
  assert.match(get, /limitRoute\(request, "auth-points-get"\)/)
  assert.doesNotMatch(get, /searchParams\.get\("fid"\)/)
  assert.doesNotMatch(get, /searchParams\.get\("walletAddress"\)/)
  assert.doesNotMatch(get, /walletToFid\(/)
})

test("in-app callers no longer hit private APIs without a session", () => {
  const home = read("app/page.tsx")
  assert.doesNotMatch(home, /\/api\/auth\/points\?walletAddress=/)
  assert.doesNotMatch(home, /\/api\/get-profile\?/)
  assert.match(home, /walletFetch\("\/api\/auth\/points"\)/)
  assert.match(home, /authFetch\(sdk, "\/api\/get-profile"\)/)
  const board = read("app/leaderboard/page.tsx")
  assert.doesNotMatch(board, /\/api\/resolve-identity/)
  assert.match(board, /fetch\(`\/api\/leaderboard\?\$\{params\}`\)/)
})

test("public leaderboard route is still cacheable and unsanitized of names/points/ranks", () => {
  const route = read("app/api/leaderboard/route.ts")
  assert.match(route, /toPublicLeaderboardRow/)
  assert.match(route, /finalSortedUsers\.map\(\(u\) => toPublicLeaderboardRow\(u\)\)/)
})
