import { type NextRequest, NextResponse } from "next/server"
import { resolvePointsFid } from "@/lib/canonical-points-fid"
import { pointsDatabase } from "@/lib/database"
import { isWalletBlocked } from "@/lib/wallet-blocklist"
import { checkClaimEligibility, getDistributionStock } from "@/lib/claim-eligibility"

export const dynamic = "force-dynamic"
export const maxDuration = 30

/**
 * Called by the client immediately BEFORE it asks the user to pay the claim fee.
 *
 * Runs every check the real claim will run -- blocklist, points, account age,
 * daily limit, cooldowns, AND whether the distribution wallet can actually pay
 * out at least one token -- without charging anything or consuming anything
 * (no SIWE nonce, no fee hash). If this says no, the user is never charged.
 *
 * It resolves identity the same way the claim route does so the two can't
 * disagree about which user_profiles row is being checked.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))

    let userFid: number | null = null
    let recipientAddress: string | null = null

    // Verified identity only: Quick Auth JWT or SIWE wallet session cookie.
    const resolved = await resolvePointsFid(request)
    const identity = resolved?.identity ?? null
    userFid = resolved?.fid ?? null
    if (identity?.kind === "wallet") recipientAddress = identity.wallet
    // Wallet-only users must hold a SIWE session BEFORE paying the fee, so the
    // claim that follows is guaranteed to be authenticated.
    if (!userFid && body.walletAddress) {
      return NextResponse.json(
        { canClaim: false, reason: "Sign in with your wallet first.", needsWalletSignIn: true },
        { status: 401 },
      )
    }

    if (!recipientAddress) recipientAddress = body.recipientAddress || body.walletAddress || null

    if (recipientAddress && isWalletBlocked(recipientAddress)) {
      return NextResponse.json(
        { canClaim: false, reason: "Wallet Blocked: This address has been permanently banned from claiming tokens." },
        { status: 403 },
      )
    }

    if (!userFid || !recipientAddress) {
      return NextResponse.json({ canClaim: false, reason: "Connect a wallet or sign in with Farcaster first." }, { status: 400 })
    }

    const user = await pointsDatabase.getUser(userFid)
    if (!user) {
      return NextResponse.json({ canClaim: false, reason: "User not found." }, { status: 404 })
    }
    if (user.available_points < 1) {
      return NextResponse.json({
        canClaim: false,
        reason: `You need at least 1 point to claim. You have ${user.available_points}.`,
        availablePoints: user.available_points,
      })
    }

    const eligibility = await checkClaimEligibility(userFid, recipientAddress)
    if (!eligibility.ok) {
      return NextResponse.json({ canClaim: false, reason: eligibility.reason }, { status: eligibility.status ?? 429 })
    }

    const stock = await getDistributionStock(user.available_points)
    const inStock = stock.filter((s) => s.inStock)

    if (inStock.length === 0) {
      const allUnknown = stock.every((s) => s.balanceUnknown)
      console.error("[v0] PREFLIGHT: no token payable", allUnknown ? "(all balance reads FAILED)" : "(genuinely empty)", stock)
      return NextResponse.json(
        {
          canClaim: false,
          reason: allUnknown
            ? "Could not reach the network to verify rewards. Please try again in a moment -- you have not been charged."
            : "Rewards are being restocked right now. Please try again shortly -- you have not been charged.",
          stock: stock.map((s) => ({ symbol: s.symbol, inStock: s.inStock, unknown: s.balanceUnknown })),
        },
        { status: 503 },
      )
    }

    return NextResponse.json({
      canClaim: true,
      availablePoints: user.available_points,
      // Only the tokens that can actually be paid out; the claim draws from these.
      availableTokens: inStock.map((s) => s.symbol),
      stock: stock.map((s) => ({ symbol: s.symbol, inStock: s.inStock })),
    })
  } catch (error) {
    console.error("[v0] Preflight error:", error)
    // Fail CLOSED: if we can't verify, don't let the user pay.
    return NextResponse.json(
      { canClaim: false, reason: "Could not verify claim availability. Please try again." },
      { status: 500 },
    )
  }
}
