export type WalletProfileRow = {
  fid: number
  wallet_address?: string | null
  is_primary?: boolean | null
  linked_fid?: number | null
}

/**
 * Pick the profile that should own points for a signed-in wallet.
 *
 * A wallet can sit on two rows: the primary account and a linked wallet
 * pseudo-FID. The unique index allows only one primary row per wallet, so the
 * primary row is the account. A linked row is followed to its primary.
 * Falling back to the session FID keeps brand-new wallet users working before
 * their profile row exists.
 */
export function pickCanonicalWalletFid(sessionFid: number, rows: WalletProfileRow[]): number {
  const primary = rows.find((row) => row.is_primary !== false && Number.isFinite(Number(row.fid)))
  if (primary) return Number(primary.fid)
  const linked = rows.find((row) => row.is_primary === false && row.linked_fid)
  if (linked?.linked_fid) return Number(linked.linked_fid)
  return sessionFid
}
