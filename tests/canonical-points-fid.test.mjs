import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { pickCanonicalWalletFid } from "../lib/canonical-points-pick.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

test("a wallet credits the primary profile, not the linked wallet row", () => {
  const rows = [
    { fid: 901823, wallet_address: "0xabc", is_primary: true, linked_fid: null },
    { fid: 2029643398, wallet_address: "0xabc", is_primary: false, linked_fid: 901823 },
  ]
  assert.equal(pickCanonicalWalletFid(2029643398, rows), 901823)
})

test("a linked-only wallet row follows linked_fid", () => {
  const rows = [{ fid: 2029643398, is_primary: false, linked_fid: 901823 }]
  assert.equal(pickCanonicalWalletFid(2029643398, rows), 901823)
})

test("a wallet-only account keeps its own fid", () => {
  const rows = [{ fid: 2014281196, is_primary: true, linked_fid: null }]
  assert.equal(pickCanonicalWalletFid(2014281196, rows), 2014281196)
  assert.equal(pickCanonicalWalletFid(2099999999, []), 2099999999)
})

test("points, game, claim, preflight, and claim-share all resolve the canonical profile", async () => {
  for (const file of [
    "app/api/auth/points/route.ts",
    "app/api/game-stats/route.ts",
    "app/api/auth/claim/route.ts",
    "app/api/auth/claim/preflight/route.ts",
    "app/api/share-claim/route.ts",
  ]) {
    const src = await read(file)
    assert.match(src, /resolvePointsFid|canonicalPointsFid/, `${file} resolves the points account`)
  }
  const claim = await read("app/api/auth/claim/route.ts")
  assert.match(claim, /canonicalPointsFid/)
  const share = await read("app/api/share-claim/route.ts")
  assert.match(share, /checkWeeklyReset/)
  assert.match(share, /total_points/)
  assert.doesNotMatch(share, /getVerifiedFid/)
})

test("Super Toby asks a wallet user to sign in before saving a scored run", async () => {
  const game = await read("app/game/page.tsx")
  assert.match(game, /ensureGameSession/)
  assert.match(game, /ensureWalletSession/)
  assert.match(game, /waitForWalletSession/)
  assert.match(game, /ensureGameSession\(!showGame\)/)
  assert.match(game, /before the game frame opens/)
  assert.doesNotMatch(game, /connect a wallet on the main app to save runs/)
})

test("a blocked Privy load stops leaving the wallet button on Connecting", async () => {
  const walletHook = await read("hooks/use-wallet.ts")
  assert.match(walletHook, /isLoading: privy\.isLoading/)
  assert.doesNotMatch(walletHook, /isLoading: !privy\.ready \|\| privy\.isLoading/)
  const corner = await read("components/wallet/wallet-corner.tsx")
  assert.match(corner, /privyBlocked/)
  assert.match(corner, /window\.location\.reload/)
  const bridge = await read("components/privy/privy-bridge.tsx")
  assert.match(bridge, /initTimedOut/)
})

test("claim-share no longer requires a Farcaster fid on the client", async () => {
  const page = await read("app/page.tsx")
  const start = page.indexOf("const awardClaimSharePoints")
  const block = page.slice(start, start + 1800)
  assert.match(block, /wallet\.address/)
  assert.doesNotMatch(block, /if \(!userFid\) return/)
})

test("wallet sign-in looks up every row for an address instead of maybeSingle", async () => {
  const verify = await read("app/api/auth/siwe/verify/route.ts")
  assert.match(verify, /ilike\("wallet_address", address\)/)
  assert.doesNotMatch(verify, /\.eq\("wallet_address", address\)\s*\n\s*\.maybeSingle\(\)/)
})
