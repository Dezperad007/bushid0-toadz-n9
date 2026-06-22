import { NextResponse } from "next/server"
import { awardPoints } from "@/lib/onchain"

// Note: This route uses your server wallet to award points on-chain.
// Ensure DISTRIBUTION_WALLET_PRIVATE_KEY and TOAD_POINTS_ADDRESS are set.

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}))
    const fid = Number.parseInt(body?.fid)
    const amount = Number.parseInt(body?.amount)
    const reason = (body?.reason || "activity") as string

    if (!Number.isFinite(fid) || fid <= 0) {
      return NextResponse.json({ error: "Invalid fid" }, { status: 400 })
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: "Invalid amount" }, { status: 400 })
    }

    const { txHash } = await awardPoints(fid, amount, reason)

    return NextResponse.json({
      success: true,
      txHash,
      fid,
      amount,
      reason,
      network: process.env.BASE_NETWORK?.toLowerCase() === "sepolia" ? "base-sepolia" : "base",
      timestamp: new Date().toISOString(),
    })
  } catch (e: any) {
    console.error("onchain award error:", e)
    return NextResponse.json({ error: e?.message || "Failed to award points" }, { status: 500 })
  }
}
