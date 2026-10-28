import { type NextRequest, NextResponse } from "next/server"
import { getWalletSession, WALLET_SESSION_COOKIE, walletSessionCookieOptions } from "@/lib/wallet-session"

export const dynamic = "force-dynamic"

/** GET: is there a valid wallet session (and for which wallet)? */
export async function GET(request: NextRequest) {
  const session = getWalletSession(request)
  return NextResponse.json(session ? { authenticated: true, wallet: session.wallet } : { authenticated: false })
}

/** DELETE: sign out (clears the wallet session cookie). */
export async function DELETE() {
  const res = NextResponse.json({ success: true })
  res.cookies.set(WALLET_SESSION_COOKIE, "", { ...walletSessionCookieOptions, maxAge: 0 })
  return res
}
