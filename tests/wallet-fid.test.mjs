import test from "node:test"
import assert from "node:assert/strict"
import {
  walletToFid,
  walletToFidLegacy,
  walletToFidV2,
  walletFidCandidates,
  isLegacyWalletFid,
  isV2WalletFid,
  WALLET_FID_V1_OFFSET,
  WALLET_FID_V2_OFFSET,
  WALLET_FID_V2_SPAN,
} from "../lib/wallet-fid.ts"

const SAMPLE = "0x1234567890abcdef1234567890abcdef12345678"

test("v2 ids sit in the 2.00B–2.10B band and fit in int4", () => {
  const v2 = walletToFidV2(SAMPLE)
  assert.equal(v2, walletToFid(SAMPLE))
  assert.ok(isV2WalletFid(v2))
  assert.equal(isLegacyWalletFid(v2), false)
  assert.ok(v2 >= WALLET_FID_V2_OFFSET)
  assert.ok(v2 < WALLET_FID_V2_OFFSET + WALLET_FID_V2_SPAN)
  assert.ok(v2 <= 2147483647)
})

test("legacy ids stay in the 2M–3M band and differ from v2", () => {
  const v1 = walletToFidLegacy(SAMPLE)
  const v2 = walletToFidV2(SAMPLE)
  assert.ok(isLegacyWalletFid(v1))
  assert.ok(v1 >= WALLET_FID_V1_OFFSET && v1 < WALLET_FID_V1_OFFSET + 1_000_000)
  assert.notEqual(v1, v2)
  assert.deepEqual(walletFidCandidates(SAMPLE), [v2, v1])
})

test("the same address is stable and case-insensitive", () => {
  assert.equal(walletToFidV2(SAMPLE), walletToFidV2(SAMPLE.toUpperCase()))
  assert.equal(walletToFidLegacy(SAMPLE), walletToFidLegacy(SAMPLE.toUpperCase()))
})
