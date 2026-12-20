import { supabase } from "@/lib/database"
import { escapeIlikeExact } from "@/lib/address-input"
import { getVerifiedFid, getVerifiedIdentity, type VerifiedIdentity } from "@/lib/verified-identity"
import { getWalletSession } from "@/lib/wallet-session"
import { pickCanonicalWalletFid, type WalletProfileRow } from "@/lib/canonical-points-pick"

export { pickCanonicalWalletFid }

async function followPrimary(fid: number): Promise<number> {
  const { data: row } = await supabase
    .from("user_profiles")
    .select("fid, is_primary, linked_fid")
    .eq("fid", fid)
    .maybeSingle()
  if (row && row.is_primary === false && row.linked_fid) {
    const { data: primary } = await supabase.from("user_profiles").select("fid").eq("fid", row.linked_fid).maybeSingle()
    if (primary?.fid) return Number(primary.fid)
  }
  return fid
}

/**
 * Points, game rewards, and claims must credit the same profile the home
 * screen reads. Wallet sessions resolve to the wallet pseudo-FID; this maps
 * that id onto the primary account that actually holds the balance.
 */
export async function canonicalPointsFid(identity: VerifiedIdentity): Promise<number> {
  if (identity.kind === "farcaster") return followPrimary(identity.fid)

  const wallet = identity.wallet.toLowerCase()
  const { data, error } = await supabase
    .from("user_profiles")
    .select("fid, wallet_address, is_primary, linked_fid")
    .ilike("wallet_address", escapeIlikeExact(wallet))
  if (error) {
    console.warn("[points] wallet profile lookup failed; following session fid", error.message)
    return followPrimary(identity.fid)
  }
  const rows = (data ?? []) as WalletProfileRow[]
  const picked = pickCanonicalWalletFid(identity.fid, rows)
  return followPrimary(picked)
}

/**
 * The October shared-wallet link left historical points on the linked row and
 * never ran the verified combine. Leaderboard display already adds those
 * totals, but available_points used for claims stayed on the primary row only.
 * After the wallet owner has signed in, move the linked balance onto the
 * primary once. The SQL function is idempotent via points_combined_at.
 */
export async function combineLinkedWalletPoints(primaryFid: number): Promise<void> {
  const { data: linked, error } = await supabase
    .from("user_profiles")
    .select("fid")
    .eq("linked_fid", primaryFid)
    .eq("link_kind", "shared_wallet")
    .is("points_combined_at", null)
  if (error || !linked?.length) return
  for (const row of linked) {
    const { error: combineError } = await supabase.rpc("combine_linked_profile", { p_fid: row.fid })
    if (combineError) console.warn("[points] combine linked wallet failed", row.fid, combineError.message)
  }
}

/**
 * Same person, two accounts: Farcaster Quick Auth plus a wallet session for a
 * wallet that currently lives on its own primary row. Link the wallet row to
 * the Farcaster account and combine the balances. Both proofs are required so
 * a typed address cannot take over someone else's wallet account.
 */
export async function linkProvenWalletToFarcaster(farcasterFid: number, wallet: string): Promise<number> {
  const address = wallet.toLowerCase()
  const primaryFid = await followPrimary(farcasterFid)
  const { data: farcaster } = await supabase
    .from("user_profiles")
    .select("fid, wallet_address, is_primary, linked_fid")
    .eq("fid", primaryFid)
    .maybeSingle()
  if (!farcaster || farcaster.is_primary === false) return primaryFid

  const bound = typeof farcaster.wallet_address === "string" ? farcaster.wallet_address.trim().toLowerCase() : ""
  if (bound && bound !== address) return primaryFid

  const { data: owners } = await supabase
    .from("user_profiles")
    .select("fid, wallet_address, is_primary, linked_fid")
    .ilike("wallet_address", escapeIlikeExact(address))
  const walletRow = (owners ?? []).find((row) => Number(row.fid) !== primaryFid && row.is_primary !== false)
  if (!walletRow) {
    if (!bound) {
      await supabase
        .from("user_profiles")
        .update({ wallet_address: address, wallet_address_verified: true, updated_at: new Date().toISOString() })
        .eq("fid", primaryFid)
    }
    return primaryFid
  }

  // Demote the wallet row first so the unique primary-wallet index allows the
  // Farcaster profile to hold the same address.
  const { error: linkError } = await supabase
    .from("user_profiles")
    .update({
      is_primary: false,
      linked_fid: primaryFid,
      link_kind: "shared_wallet",
      updated_at: new Date().toISOString(),
    })
    .eq("fid", walletRow.fid)
    .eq("is_primary", true)
  if (linkError) {
    console.warn("[points] wallet link failed", linkError.message)
    return primaryFid
  }
  if (!bound) {
    await supabase
      .from("user_profiles")
      .update({ wallet_address: address, wallet_address_verified: true, updated_at: new Date().toISOString() })
      .eq("fid", primaryFid)
  }
  await combineLinkedWalletPoints(primaryFid)
  return primaryFid
}

/**
 * Resolve the profile a points or claim request should read and write.
 * When the same request carries both a Farcaster login and a wallet session,
 * the wallet account is linked first so later Coinbase-only visits land on
 * the same balance.
 */
export async function resolvePointsFid(request: Request): Promise<{ fid: number; identity: VerifiedIdentity } | null> {
  const farcasterFid = await getVerifiedFid(request)
  const walletSession = getWalletSession(request)
  if (farcasterFid && walletSession) {
    const fid = await linkProvenWalletToFarcaster(farcasterFid, walletSession.wallet)
    await combineLinkedWalletPoints(fid)
    return { fid, identity: { kind: "farcaster", fid: farcasterFid } }
  }
  const identity = await getVerifiedIdentity(request)
  if (!identity) return null
  const fid = await canonicalPointsFid(identity)
  if (identity.kind === "wallet") await combineLinkedWalletPoints(fid)
  return { fid, identity }
}
