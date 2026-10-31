import { supabase } from "@/lib/database"
import { getVaultOwnerKey } from "@/lib/vault-identity"
import { getVerifiedIdentity, type VerifiedIdentity } from "@/lib/verified-identity"
import { MAX_SAVED_WALLETS } from "@/lib/tobyworld-nfts"

export interface VaultWalletRow {
  id: string
  address: string
  label: string | null
  position: number
  owner_key?: string | null
}

/** The caller's own verified owner columns (never from the request body). */
export function ownerColumns(identity: VerifiedIdentity | null): { owner_fid: number | null; owner_wallet: string | null } {
  if (!identity) return { owner_fid: null, owner_wallet: null }
  return {
    owner_fid: identity.fid,
    owner_wallet: identity.kind === "wallet" ? identity.wallet.toLowerCase() : null,
  }
}

/**
 * Saved vault wallets for this caller: rows under the anonymous owner_key plus
 * rows tagged with the caller's verified fid / wallet, so the vault follows a
 * signed-in user across Farcaster, browser, and Base app. Deduped by address,
 * owner_key rows first, capped at MAX_SAVED_WALLETS.
 */
export async function listVaultWalletsUnion(
  request: Request,
  opts: { ownerKey?: string | null; identity?: VerifiedIdentity | null } = {},
): Promise<VaultWalletRow[]> {
  const ownerKey = opts.ownerKey !== undefined ? opts.ownerKey : await getVaultOwnerKey(request)
  const identity = opts.identity !== undefined ? opts.identity : await getVerifiedIdentity(request).catch(() => null)
  const { owner_fid, owner_wallet } = ownerColumns(identity)
  const filters: string[] = []
  if (ownerKey) filters.push(`owner_key.eq.${ownerKey}`)
  if (owner_fid) filters.push(`owner_fid.eq.${owner_fid}`)
  if (owner_wallet && /^0x[0-9a-f]{40}$/.test(owner_wallet)) filters.push(`owner_wallet.eq.${owner_wallet}`)
  if (filters.length === 0) return []
  const { data, error } = await supabase
    .from("vault_saved_wallets")
    .select("id, address, label, position, owner_key, created_at")
    .or(filters.join(","))
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
  if (error) throw error
  const rows = (data ?? []) as (VaultWalletRow & { created_at?: string })[]
  // owner_key rows first so this browser's ordering is stable.
  rows.sort((a, b) => Number(b.owner_key === ownerKey) - Number(a.owner_key === ownerKey))
  const out: VaultWalletRow[] = []
  for (const r of rows) {
    const a = String(r.address || "").toLowerCase()
    if (out.some((o) => o.address === a)) continue
    out.push({ id: r.id, address: a, label: r.label, position: r.position })
    if (out.length >= MAX_SAVED_WALLETS) break
  }
  return out.map((r, i) => ({ ...r, position: i }))
}
