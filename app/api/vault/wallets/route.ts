import { type NextRequest, NextResponse } from "next/server"
import { ethers } from "ethers"
import { supabase } from "@/lib/database"
import { ensureVaultOwnerKey, getVaultOwnerKey } from "@/lib/vault-identity"
import { MAX_WALLETS_PER_QUERY } from "@/lib/tobyworld-nfts"

export interface SavedWallet {
  id: string
  address: string
  label: string | null
  position: number
}

const LABEL_MAX = 32

function cleanLabel(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim().slice(0, LABEL_MAX)
  return trimmed.length > 0 ? trimmed : null
}

async function listFor(ownerKey: string): Promise<SavedWallet[]> {
  const { data, error } = await supabase
    .from("vault_saved_wallets")
    .select("id, address, label, position")
    .eq("owner_key", ownerKey)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
  if (error) throw error
  return (data ?? []) as SavedWallet[]
}

/** GET /api/vault/wallets — this visitor's saved wallets. */
export async function GET() {
  try {
    const ownerKey = await getVaultOwnerKey()
    const wallets = ownerKey ? await listFor(ownerKey) : []
    return NextResponse.json({ wallets })
  } catch (error) {
    console.error("[v0] /api/vault/wallets GET failed:", error)
    return NextResponse.json({ error: "Could not load saved wallets." }, { status: 500 })
  }
}

/** POST { address, label? } — save a wallet. Idempotent on address. */
export async function POST(request: NextRequest) {
  let body: { address?: unknown; label?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
  }

  const address = typeof body.address === "string" ? body.address.trim().toLowerCase() : ""
  if (!ethers.isAddress(address)) {
    return NextResponse.json({ error: "A valid 0x wallet address is required." }, { status: 400 })
  }

  try {
    const ownerKey = await ensureVaultOwnerKey()
    const current = await listFor(ownerKey)
    if (current.some((w) => w.address === address)) {
      return NextResponse.json({ wallets: current })
    }
    if (current.length >= MAX_WALLETS_PER_QUERY) {
      return NextResponse.json(
        { error: `You can save up to ${MAX_WALLETS_PER_QUERY} wallets.`, wallets: current },
        { status: 400 },
      )
    }
    const { error } = await supabase.from("vault_saved_wallets").insert({
      owner_key: ownerKey,
      address,
      label: cleanLabel(body.label),
      position: current.length,
    })
    if (error) throw error
    return NextResponse.json({ wallets: await listFor(ownerKey) })
  } catch (error) {
    console.error("[v0] /api/vault/wallets POST failed:", error)
    return NextResponse.json({ error: "Could not save that wallet." }, { status: 500 })
  }
}

/** PATCH { id, label } — rename a saved wallet. */
export async function PATCH(request: NextRequest) {
  let body: { id?: unknown; label?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
  }
  const id = typeof body.id === "string" ? body.id : ""
  if (!id) return NextResponse.json({ error: "id is required." }, { status: 400 })

  try {
    const ownerKey = await getVaultOwnerKey()
    if (!ownerKey) return NextResponse.json({ error: "No saved wallets." }, { status: 404 })
    const { error } = await supabase
      .from("vault_saved_wallets")
      .update({ label: cleanLabel(body.label) })
      .eq("owner_key", ownerKey)
      .eq("id", id)
    if (error) throw error
    return NextResponse.json({ wallets: await listFor(ownerKey) })
  } catch (error) {
    console.error("[v0] /api/vault/wallets PATCH failed:", error)
    return NextResponse.json({ error: "Could not rename that wallet." }, { status: 500 })
  }
}

/** DELETE ?id=... — forget a saved wallet. */
export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? ""
  if (!id) return NextResponse.json({ error: "id is required." }, { status: 400 })

  try {
    const ownerKey = await getVaultOwnerKey()
    if (!ownerKey) return NextResponse.json({ error: "No saved wallets." }, { status: 404 })
    const { error } = await supabase.from("vault_saved_wallets").delete().eq("owner_key", ownerKey).eq("id", id)
    if (error) throw error
    return NextResponse.json({ wallets: await listFor(ownerKey) })
  } catch (error) {
    console.error("[v0] /api/vault/wallets DELETE failed:", error)
    return NextResponse.json({ error: "Could not remove that wallet." }, { status: 500 })
  }
}
