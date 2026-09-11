import { type NextRequest, NextResponse } from "next/server"

export type SwapTxStatus = "pending" | "preconfirmed" | "confirmed" | "reverted"

const PRECONF_RPC = "https://mainnet-preconf.base.org"
const RPC_ENDPOINTS = [
  process.env.BASE_RPC_URL,
  process.env.BASE_RPC_URL_2,
  "https://mainnet.base.org",
  "https://base.drpc.org",
].filter((u): u is string => !!u)

async function rpc(endpoint: string, method: string, params: unknown[]): Promise<any> {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(4_000),
  })
  if (!res.ok) throw new Error(`${endpoint} ${res.status}`)
  const j = await res.json()
  if (j.error) throw new Error(j.error.message ?? "rpc error")
  return j.result
}

/** Flashblocks preconfirmation (~200ms). Only ever used as a fast *positive* signal. */
async function preconfStatus(hash: string): Promise<"preconfirmed" | "confirmed" | null> {
  try {
    const r = await rpc(PRECONF_RPC, "base_transactionStatus", [hash])
    if (r?.status === "preconfirmed" || r?.status === "confirmed") return r.status
  } catch {
    /* fall through to the canonical receipt */
  }
  return null
}

/** Canonical answer: the receipt. Only a receipt with status 0x0 is a revert. */
async function receiptStatus(hash: string): Promise<{ status: SwapTxStatus; blockNumber?: string }> {
  for (const endpoint of RPC_ENDPOINTS) {
    try {
      const receipt = await rpc(endpoint, "eth_getTransactionReceipt", [hash])
      if (!receipt) return { status: "pending" }
      return {
        status: receipt.status === "0x1" ? "confirmed" : "reverted",
        blockNumber: receipt.blockNumber,
      }
    } catch {
      /* try the next endpoint */
    }
  }
  return { status: "pending" }
}

/**
 * Reports the true state of a submitted swap.
 *
 * A previous version returned "failed" whenever the tx simply had not shown up
 * within two seconds, which the UI rendered as "reverted on-chain" for swaps
 * that had in fact landed. Now a tx that is merely not yet mined is "pending",
 * and "reverted" requires an actual receipt with status 0x0.
 */
export async function GET(req: NextRequest) {
  const hash = req.nextUrl.searchParams.get("hash")?.trim() ?? ""
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) {
    return NextResponse.json({ error: "Transaction hash required" }, { status: 400 })
  }

  const fast = await preconfStatus(hash)
  if (fast) {
    return NextResponse.json({ hash, status: fast, success: true }, { headers: { "Cache-Control": "no-store" } })
  }

  const { status, blockNumber } = await receiptStatus(hash)
  return NextResponse.json(
    { hash, status, blockNumber, success: status !== "reverted" },
    { headers: { "Cache-Control": "no-store" } },
  )
}
