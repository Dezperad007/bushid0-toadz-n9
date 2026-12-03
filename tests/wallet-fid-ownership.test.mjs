import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { pickWalletFid, pickWalletFidRow, walletRowBelongsTo, walletFidCandidates } from "../lib/wallet-fid.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")
const ME = "0x1234567890abcdef1234567890abcdef12345678"
const OTHER = "0x9999999999999999999999999999999999999999"
const [V2, V1] = walletFidCandidates(ME)

test("M-2: a brand-new wallet gets its v2 id", () => {
  assert.equal(pickWalletFid(ME, []), V2)
})

test("M-2: before the migration a v1 row bound to the signer (or unbound) is reused", () => {
  assert.equal(pickWalletFid(ME, [{ fid: V1, wallet_address: ME.toUpperCase().replace("0X", "0x") }]), V1)
  assert.equal(pickWalletFid(ME, [{ fid: V1, wallet_address: null }]), V1)
})

test("M-2: after the migration the v2 row wins", () => {
  assert.equal(pickWalletFid(ME, [{ fid: V2, wallet_address: ME }]), V2)
  assert.equal(pickWalletFid(ME, [{ fid: V2, wallet_address: ME }, { fid: V1, wallet_address: ME }]), V2)
})

test("M-2: a colliding v1 row owned by another wallet is never reused", () => {
  assert.equal(pickWalletFid(ME, [{ fid: V1, wallet_address: OTHER }]), V2)
  assert.equal(pickWalletFidRow(ME, [{ fid: V1, wallet_address: OTHER }]), null)
})

test("M-2: if every candidate belongs to another wallet the result is a conflict (null)", () => {
  assert.equal(pickWalletFid(ME, [{ fid: V2, wallet_address: OTHER }, { fid: V1, wallet_address: OTHER }]), null)
  assert.equal(pickWalletFid(ME, [{ fid: V2, wallet_address: OTHER }]), null)
  assert.equal(walletRowBelongsTo({ fid: 1, wallet_address: OTHER }, ME), false)
})

test("M-2: resolveWalletFid and SIWE verify enforce ownership; identity treats conflicts as signed out", async () => {
  const resolve = await read("lib/resolve-wallet-fid.ts")
  assert.match(resolve, /select\("fid, wallet_address"\)/)
  assert.match(resolve, /pickWalletFid\(/)
  assert.match(resolve, /WalletFidConflictError/)
  const ident = await read("lib/verified-identity.ts")
  assert.match(ident, /instanceof WalletFidConflictError\) return null/)
  const siwe = await read("app/api/auth/siwe/verify/route.ts")
  assert.match(siwe, /pickWalletFidRow\(address, rows\)/)
  assert.ok(siwe.indexOf("walletRowBelongsTo(current, address)") < siwe.indexOf('.update({ wallet_address: address, wallet_address_verified: true })'))
  for (const p of ["app/api/update-profile/route.ts", "app/api/get-profile/route.ts", "app/api/auth/siwe/verify/route.ts"]) {
    assert.doesNotMatch(await read(p), /rows\.find\(\(r\) => r\.fid === v1\)/, p)
  }
})

test("M-2: the v2 migration is idempotent, has a dry run, and is not part of the applied set", async () => {
  const sql = await read("supabase/migrations/20261203_wallet_fid_v2_idempotent.sql")
  assert.match(sql, /NOT APPLIED/)
  assert.match(sql, /create table if not exists public\.wallet_fid_v2_map/)
  assert.match(sql, /on conflict \(old_fid\) do nothing/)
  assert.match(sql, /where mp\.applied_at is null/)
  assert.match(sql, /v1_rows_with_wallet_candidates/)
  assert.doesNotMatch(sql.split("/*")[0], /\b(update|delete|insert|alter|create)\b\s+(table|public|into|from)/i)
  assert.doesNotMatch(sql.replace(/user_profiles_backup_20261101/g, ""), /update public\.user_profiles_backup/)
})
