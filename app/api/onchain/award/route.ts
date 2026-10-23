import { NextResponse } from "next/server"
import { awardPoints } from "@/lib/onchain"
import { isInternalRequest } from "@/lib/internal-auth"

/**
 * Signs an on-chain awardPoints() with the distribution wallet.
 * Operator/server-only: nothing in the client calls this route.
 */
export async function POST(request: Request) {
  if (!isInternalRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await request.json().catch(() => null)
  const fid = Number(body?.fid)
  const amount = Number(body?.amount)
  const reason = typeof body?.reason === "string" ? body.reason.slice(0, 64) : "operator_award"

  if (!Number.isInteger(fid) || fid <= 0 || !Number.isInteger(amount) || amount <= 0 || amount > 1_000_000) {
    return NextResponse.json({ error: "fid and amount must be positive integers" }, { status: 400 })
  }

  try {
    const hash = await awardPoints(fid, amount, reason)
    return NextResponse.json({ ok: true, hash })
  } catch (error) {
    console.error("[onchain/award] failed", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Award failed" }, { status: 500 })
  }
}
