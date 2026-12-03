import { ethers } from "ethers"

/**
 * Pseudo-FID generators for wallet-only users.
 *
 * History: the original points system used keccak256(address) -> first 4 bytes
 * -> mod 1e6 + 2_000_000 (range 2_000_000–2_999_999). Real wallet-user rows
 * already live under those FIDs, so that formula is kept as the *legacy*
 * lookup. Farcaster FIDs are incrementing integers (already past 1.8M in this
 * app) and will eventually enter that band, so new wallet users must not be
 * given IDs in 2M–3M.
 *
 * v2 namespace: 2_000_000_000 + (hash % 100_000_000) → 2.00B–2.10B.
 * That is still inside signed int4 (max 2_147_483_647) and centuries beyond
 * any plausible Farcaster FID. Lookups try an existing v1 row first, then v2;
 * brand-new wallets are created under v2. A one-time SQL migration (see
 * supabase/migrations/20261202_wallet_fid_v2.sql) remaps leftover v1 rows;
 * it has not been applied.
 *
 * Every read/write path that keys a wallet user by FID must use
 * `walletFidCandidates` / `resolveWalletFid`, not only `walletToFid`.
 */

/** Legacy band still occupied by existing wallet-only rows. */
export const WALLET_FID_V1_OFFSET = 2_000_000
export const WALLET_FID_V1_SPAN = 1_000_000

/** New non-colliding band for wallet-only users. Fits in int4. */
export const WALLET_FID_V2_OFFSET = 2_000_000_000
export const WALLET_FID_V2_SPAN = 100_000_000

function addressHashInt(address: string): number {
  const addressHash = ethers.keccak256(ethers.toUtf8Bytes(address.toLowerCase()))
  return Math.abs(Number.parseInt(addressHash.slice(2, 10), 16))
}

/** Legacy pseudo-FID (2_000_000–2_999_999). Do not use for new inserts. */
export function walletToFidLegacy(address: string): number {
  return (addressHashInt(address) % WALLET_FID_V1_SPAN) + WALLET_FID_V1_OFFSET
}

/**
 * Canonical *new* wallet pseudo-FID (2.00B–2.10B).
 * Prefer `resolveWalletFid` when a row may already exist under the legacy id.
 */
export function walletToFid(address: string): number {
  return walletToFidV2(address)
}

export function walletToFidV2(address: string): number {
  return (addressHashInt(address) % WALLET_FID_V2_SPAN) + WALLET_FID_V2_OFFSET
}

/** Lookup order: existing v1 first (until migrated), then v2 (new / migrated). */
export function walletFidCandidates(address: string): [v2: number, v1: number] {
  return [walletToFidV2(address), walletToFidLegacy(address)]
}

export function isLegacyWalletFid(fid: number): boolean {
  return fid >= WALLET_FID_V1_OFFSET && fid < WALLET_FID_V1_OFFSET + WALLET_FID_V1_SPAN
}

export function isV2WalletFid(fid: number): boolean {
  return fid >= WALLET_FID_V2_OFFSET && fid < WALLET_FID_V2_OFFSET + WALLET_FID_V2_SPAN
}

export interface WalletFidRow {
  fid: number
  wallet_address?: string | null
}

/**
 * A pseudo-FID row only belongs to a signer when its stored wallet is that
 * signer (or the row was never bound to a wallet). The v1 band is only 1e6
 * wide, so a different wallet can hash to an existing row's FID; without this
 * check that wallet would act as the other user.
 */
export function walletRowBelongsTo(row: WalletFidRow | null | undefined, address: string): boolean {
  if (!row) return false
  const stored = typeof row.wallet_address === "string" ? row.wallet_address.trim().toLowerCase() : ""
  return stored === "" || stored === address.toLowerCase()
}

/**
 * Picks the FID a signing wallet should use from the rows found under its v2/v1
 * candidates. Works before the v2 migration (rows still on v1) and after it
 * (rows moved to v2):
 *   1. v2 row that belongs to the signer
 *   2. v1 row that belongs to the signer
 *   3. v2 for a brand-new wallet when no v2 row exists yet
 *   4. null: every candidate is taken by a different wallet (collision)
 */
export function pickWalletFid(address: string, rows: WalletFidRow[]): number | null {
  const [v2, v1] = walletFidCandidates(address)
  const byFid = new Map<number, WalletFidRow>()
  for (const r of rows) byFid.set(Number(r.fid), r)
  const v2Row = byFid.get(v2)
  const v1Row = byFid.get(v1)
  if (v2Row && walletRowBelongsTo(v2Row, address)) return v2
  if (v1Row && walletRowBelongsTo(v1Row, address)) return v1
  if (!v2Row) return v2
  return null
}

/** Like pickWalletFid, but returns the matching row itself (or null). */
export function pickWalletFidRow<T extends WalletFidRow>(address: string, rows: T[]): T | null {
  const fid = pickWalletFid(address, rows)
  if (fid === null) return null
  return rows.find((r) => Number(r.fid) === fid) ?? null
}
