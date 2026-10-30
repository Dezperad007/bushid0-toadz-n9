import { type NextRequest, NextResponse } from "next/server"
import { getVerifiedFid } from "@/lib/verified-identity"
import { supabaseServiceRole as supabase } from "@/lib/supabase-server"

export const dynamic = "force-dynamic"

/**
 * Combine points of shared-wallet linked fids into their primary (migration 20261030b).
 * Proof of ownership: the caller signs in with Quick Auth as the primary or a linked fid, AND Neynar must report
 * the shared wallet as a verified (or custody) address on BOTH fids. Each fid's wallet verification is a signature
 * made by that fid's custody, so one person controlling both accounts is proven without trusting the caller's word.
 * GET = dry check (what would combine); POST = perform via the security-definer combine_linked_profile().
 */
async function neynarAddresses(fids: number[]): Promise<Map<number, Set<string>>> {
  const out = new Map<number, Set<string>>()
  const key = process.env.NEYNAR_API_KEY
  if (!key || fids.length === 0) return out
  const res = await fetch(`https://api.neynar.com/v2/farcaster/user/bulk?fids=${fids.join(",")}`, {
    headers: { accept: "application/json", api_key: key },
    cache: "no-store",
  })
  if (!res.ok) return out
  const data = await res.json()
  for (const u of data.users ?? []) {
    const addrs = [u.custody_address, ...(u.verified_addresses?.eth_addresses ?? [])]
      .filter(Boolean)
      .map((a: string) => a.toLowerCase())
    out.set(Number(u.fid), new Set(addrs))
  }
  return out
}

async function plan(fid: number) {
  const { data: me } = await supabase
    .from("user_profiles")
    .select("fid, linked_fid, link_kind, is_primary, wallet_address")
    .eq("fid", fid)
    .maybeSingle()
  if (!me) return { error: "profile not found" as const }
  const primaryFid = me.link_kind === "shared_wallet" ? me.linked_fid : me.fid
  const { data: primary } = await supabase.from("user_profiles").select("fid, wallet_address").eq("fid", primaryFid).maybeSingle()
  const { data: links } = await supabase
    .from("user_profiles")
    .select("fid, wallet_address, total_points")
    .eq("linked_fid", primaryFid)
    .eq("link_kind", "shared_wallet")
    .is("points_combined_at", null)
  const wallet = primary?.wallet_address?.toLowerCase()
  if (!wallet || !links?.length) return { primaryFid, eligible: [] as number[], pending: [] as number[] }
  const addrs = await neynarAddresses([primaryFid, ...links.map((l) => l.fid)])
  const primaryOk = addrs.get(primaryFid)?.has(wallet) ?? false
  const eligible = links
    .filter((l) => primaryOk && l.wallet_address?.toLowerCase() === wallet && addrs.get(l.fid)?.has(wallet))
    .map((l) => l.fid)
  return { primaryFid, eligible, pending: links.map((l) => l.fid).filter((f) => !eligible.includes(f)) }
}

export async function GET(request: NextRequest) {
  const fid = await getVerifiedFid(request)
  if (!fid) return NextResponse.json({ error: "sign in required" }, { status: 401 })
  return NextResponse.json(await plan(fid))
}

export async function POST(request: NextRequest) {
  const fid = await getVerifiedFid(request)
  if (!fid) return NextResponse.json({ error: "sign in required" }, { status: 401 })
  const p = await plan(fid)
  if ("error" in p) return NextResponse.json(p, { status: 404 })
  const combined: { fid: number; points: number }[] = []
  for (const linked of p.eligible) {
    const { data, error } = await supabase.rpc("combine_linked_profile", { p_fid: linked })
    if (error) return NextResponse.json({ error: "combine failed", combined }, { status: 500 })
    combined.push({ fid: linked, points: Number(data) || 0 })
  }
  return NextResponse.json({ primaryFid: p.primaryFid, combined, pending: p.pending })
}
