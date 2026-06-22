import { type NextRequest, NextResponse } from "next/server"
import { createFlashblocksClient, pollTransactionStatus } from "@/lib/flashblocks"

/**
 * Polls base_transactionStatus for preconfirmed inclusion
 * Returns much faster than eth_getTransactionReceipt
 */
export async function GET(req: NextRequest) {
  try {
    const txHash = req.nextUrl.searchParams.get("hash")
    if (!txHash) {
      return NextResponse.json({ error: "Transaction hash required" }, { status: 400 })
    }

    console.log(`[v0] Polling transaction status for ${txHash}`)

    const client = createFlashblocksClient()
    const result = await pollTransactionStatus(client, txHash, 10)

    return NextResponse.json({
      hash: txHash,
      status: result.status,
      blockNumber: result.blockNumber,
      includedAt: result.includedAt,
      // 0x1 = success, 0x0 = failed
      success: result.status !== 'failed',
    })
  } catch (error) {
    console.error("[v0] Error polling transaction status:", error)
    return NextResponse.json(
      { error: "Failed to poll transaction status" },
      { status: 500 }
    )
  }
}
