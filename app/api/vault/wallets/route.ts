import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { ethers } from "ethers"
import { supabase } from "@/lib/database"
import { ensureVaultOwnerKey, getVaultOwnerKey } from "@/lib/vault-identity"
import { MAX_SAVED_WALLETS } from "@/lib/tobyworld-nfts"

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

/** GET /api/vault/wallets — this visitor's saved wallets. Echoes the owner key so the client can store it. */
export async function GET(request: NextRequest) {
  try {
    const ownerKey = await getVaultOwnerKey(request)
    const wallets = ownerKey ? await listFor(ownerKey) : []
    return NextResponse.json({ wallets, ownerKey })
  } catch (error) {
    console.error("[v0] /api/vault/wallets GET failed:", error)
    return NextResponse.json({ error: "Could not load saved wallets." }, { status: 500 })
  }
}

/** POST { address, label? } — save a wallet. Idempotent on address. */
export async function POST(request: NextRequest) {
  let body: { address?: unknown; label?: unknown }
  try {
    const __jb48 = await parseJsonBody(request)
    if (!__jb48.ok) return badJsonResponse()
    body = __jb48.data
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
  }

  const address = typeof body.address === "string" ? body.address.trim().toLowerCase() : ""
  if (!ethers.isAddress(address)) {
    return NextResponse.json({ error: "A valid 0x wallet address is required." }, { status: 400 })
  }

  try {
    const ownerKey = await ensureVaultOwnerKey(request)
    const current = await listFor(ownerKey)
    if (current.some((w) => w.address === address)) {
      return NextResponse.json({ wallets: current, ownerKey })
    }
    if (current.length >= MAX_SAVED_WALLETS) {
      return NextResponse.json(
        { error: `You can add up to ${MAX_SAVED_WALLETS} wallets.`, wallets: current, ownerKey },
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
    return NextResponse.json({ wallets: await listFor(ownerKey), ownerKey })
  } catch (error) {
    console.error("[v0] /api/vault/wallets POST failed:", error)
    return NextResponse.json({ error: "Could not add that wallet." }, { status: 500 })
  }
}

/** PATCH { id, label } — rename a saved wallet. */
export async function PATCH(request: NextRequest) {
  let body: { id?: unknown; label?: unknown }
  try {
    const __jb88 = await parseJsonBody(request)
    if (!__jb88.ok) return badJsonResponse()
    body = __jb88.data
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
  }
  const id = typeof body.id === "string" ? body.id : ""
  if (!id) return NextResponse.json({ error: "id is required." }, { status: 400 })

  try {
    const ownerKey = await getVaultOwnerKey(request)
    if (!ownerKey) return NextResponse.json({ error: "No saved wallets." }, { status: 404 })
    const { error } = await supabase
      .from("vault_saved_wallets")
      .update({ label: cleanLabel(body.label) })
      .eq("owner_key", ownerKey)
      .eq("id", id)
    if (error) throw error
    return NextResponse.json({ wallets: await listFor(ownerKey), ownerKey })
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
    const ownerKey = await getVaultOwnerKey(request)
    if (!ownerKey) return NextResponse.json({ error: "No saved wallets." }, { status: 404 })
    const { error } = await supabase.from("vault_saved_wallets").delete().eq("owner_key", ownerKey).eq("id", id)
    if (error) throw error
    return NextResponse.json({ wallets: await listFor(ownerKey), ownerKey })
  } catch (error) {
    console.error("[v0] /api/vault/wallets DELETE failed:", error)
    return NextResponse.json({ error: "Could not remove that wallet." }, { status: 500 })
  }
}
