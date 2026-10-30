import { authDomainFor } from "@/lib/app-domains"
import { createClient, Errors } from "@farcaster/quick-auth"

const quickAuthClient = createClient()

/** Domain the Quick Auth JWT must have been issued for: request host if it is one of ours, else env default. */
function expectedDomain(request: Request): string {
  return authDomainFor(request)
}

/**
 * Returns the caller's FID from a verified Farcaster Quick Auth JWT
 * (`Authorization: Bearer <token>`, as sent by `sdk.quickAuth.fetch`), or null.
 * Never trusts X-User-FID headers, body.fid, or wallet-derived FIDs.
 */
export async function getVerifiedFid(request: Request): Promise<number | null> {
  const authorization = request.headers.get("authorization") || ""
  if (!authorization.startsWith("Bearer ")) return null
  const token = authorization.slice(7).trim()
  if (!token) return null
  try {
    const payload = await quickAuthClient.verifyJwt({ token, domain: expectedDomain(request) })
    const fid = Number(payload.sub)
    return Number.isSafeInteger(fid) && fid > 0 ? fid : null
  } catch (e) {
    if (!(e instanceof Errors.InvalidTokenError)) console.error("[auth] Quick Auth verification error:", e)
    return null
  }
}

export type VerifiedIdentity =
  | { kind: "farcaster"; fid: number }
  | { kind: "wallet"; fid: number; wallet: string }

/**
 * Verified identity: Farcaster Quick Auth JWT first, else a signed SIWE wallet
 * session cookie (issued by /api/auth/siwe/verify). Wallet users get their
 * canonical pseudo-FID (walletToFid), which is how user_profiles keys them.
 */
export async function getVerifiedIdentity(request: Request): Promise<VerifiedIdentity | null> {
  const fid = await getVerifiedFid(request)
  if (fid) return { kind: "farcaster", fid }
  const { getWalletSession } = await import("@/lib/wallet-session")
  const session = getWalletSession(request)
  return session ? { kind: "wallet", fid: session.fid, wallet: session.wallet } : null
}
