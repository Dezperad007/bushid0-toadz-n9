import { NextRequest, NextResponse } from "next/server"
import { createPublicClient, fallback, http, isAddress, getAddress } from "viem"
import { base, mainnet } from "viem/chains"
import { normalize } from "viem/ens"
import { limitRoute } from "@/lib/route-rate-limit"
import { classifyRecipient } from "@/lib/wallet-send"

/**
 * GET /api/wallet/recipient?input=<0x address | name.eth | name.base.eth>
 * Read-only: resolves a name, says whether the address is a contract, and returns the
 * current Base gas price for the fee estimate. Nothing is signed or sent here.
 */
const BASE_COIN_TYPE = 2147492101n // ENSIP-11: 0x80000000 | 8453

const l1 = createPublicClient({
  chain: mainnet,
  transport: fallback([http("https://ethereum-rpc.publicnode.com"), http("https://eth.llamarpc.com"), http("https://cloudflare-eth.com")]),
})
const l2 = createPublicClient({
  chain: base,
  transport: fallback([http("https://mainnet.base.org"), http("https://base.drpc.org"), http("https://1rpc.io/base")]),
})

const cache = new Map<string, { at: number; value: { address: string | null; source: string | null } }>()

async function resolveName(name: string): Promise<{ address: string | null; source: "base" | "ens" | null }> {
  const hit = cache.get(name)
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.value as any
  let n: string
  try {
    n = normalize(name)
  } catch {
    return { address: null, source: null }
  }
  const onBase = await l1.getEnsAddress({ name: n, coinType: BASE_COIN_TYPE }).catch(() => null)
  const value = onBase
    ? { address: getAddress(onBase), source: "base" as const }
    : await l1
        .getEnsAddress({ name: n })
        .then((a) => (a ? { address: getAddress(a), source: "ens" as const } : { address: null, source: null }))
        .catch(() => ({ address: null, source: null }))
  cache.set(name, { at: Date.now(), value })
  return value
}

export async function GET(req: NextRequest) {
  const limited = await limitRoute(req, "wallet-recipient")
  if (limited) return limited
  const input = (req.nextUrl.searchParams.get("input") ?? "").slice(0, 120)
  const r = classifyRecipient(input)
  if (r.kind === "empty" || r.kind === "invalid") return NextResponse.json({ ok: false, error: r.kind === "invalid" ? r.reason : "Enter an address." }, { status: 400 })

  let address: string
  let name: string | null = null
  let source: "address" | "base" | "ens" = "address"
  if (r.kind === "name") {
    const res = await resolveName(r.name)
    if (!res.address) return NextResponse.json({ ok: false, error: `No address is set for ${r.name}.` }, { status: 404 })
    address = res.address
    name = r.name
    source = res.source ?? "ens"
  } else {
    if (!isAddress(r.address, { strict: true })) {
      return NextResponse.json({ ok: false, error: "This address has a capitalization (checksum) error. Copy it again from the source." }, { status: 400 })
    }
    address = getAddress(r.address)
  }

  const [code, gasPrice] = await Promise.all([
    // EIP-7702 delegated wallets (code 0xef0100…) are still personal wallets, not contracts.
    l2.getCode({ address: address as `0x${string}` }).then((c) => !!c && c !== "0x" && !c.toLowerCase().startsWith("0xef0100")).catch(() => null),
    l2.getGasPrice().catch(() => null),
  ])
  return NextResponse.json({
    ok: true,
    address,
    name,
    source,
    isContract: code,
    gasPriceWei: gasPrice != null ? gasPrice.toString() : null,
  })
}
