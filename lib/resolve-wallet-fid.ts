import { supabase } from "@/lib/database"
import { walletFidCandidates, walletToFidV2 } from "@/lib/wallet-fid"

/**
 * Returns the FID that this wallet already lives under, or the v2 id for a
 * brand-new wallet. Existing v1 rows stay on v1 until the planned migration
 * remaps them. After that, only v2 rows remain and this still returns v2.
 */
export async function resolveWalletFid(address: string): Promise<number> {
  const [v2, v1] = walletFidCandidates(address)
  const { data, error } = await supabase.from("user_profiles").select("fid").in("fid", [v2, v1])
  if (error) {
    console.warn("[wallet-fid] lookup failed; falling back to v2", error.message)
    return v2
  }
  const found = new Set((data ?? []).map((row: { fid: number }) => Number(row.fid)))
  if (found.has(v1) && !found.has(v2)) return v1
  if (found.has(v2)) return v2
  return walletToFidV2(address)
}
