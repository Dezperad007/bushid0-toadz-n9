import { supabase } from "@/lib/database"
import { pickWalletFid, walletFidCandidates, walletToFidV2 } from "@/lib/wallet-fid"

/** Thrown when every pseudo-FID candidate for a wallet is owned by another wallet. */
export class WalletFidConflictError extends Error {
  constructor() {
    super("wallet pseudo-FID is owned by a different wallet")
    this.name = "WalletFidConflictError"
  }
}

/**
 * Returns the FID that this wallet already lives under, or the v2 id for a
 * brand-new wallet. A row is only reused when its wallet_address is this
 * wallet (or still unbound), so a wallet whose legacy hash collides with
 * another user's FID can never act as that user. Works before and after the
 * v2 migration (supabase/migrations/20261203_wallet_fid_v2_idempotent.sql).
 */
export async function resolveWalletFid(address: string): Promise<number> {
  const v2 = walletToFidV2(address)
  const candidates = walletFidCandidates(address)
  const { data, error } = await supabase.from("user_profiles").select("fid, wallet_address").in("fid", candidates)
  if (error) {
    console.warn("[wallet-fid] lookup failed; falling back to v2", error.message)
    return v2
  }
  const picked = pickWalletFid(address, (data ?? []) as { fid: number; wallet_address: string | null }[])
  if (picked === null) {
    console.error("[SECURITY] wallet pseudo-FID collision: every candidate row belongs to another wallet")
    throw new WalletFidConflictError()
  }
  return picked
}
