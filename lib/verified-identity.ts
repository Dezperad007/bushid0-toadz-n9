import { createClient, Errors } from "@farcaster/quick-auth"

const quickAuthClient = createClient()

/** Domain the Quick Auth JWT must have been issued for. */
function expectedDomain(request: Request): string {
  const configured = process.env.QUICK_AUTH_DOMAIN || process.env.NEXT_PUBLIC_BASE_URL
  if (configured) {
    try {
      return new URL(configured.startsWith("http") ? configured : `https://${configured}`).hostname
    } catch {
      /* fall through */
    }
  }
  return new URL(request.url).hostname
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
