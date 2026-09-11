import { cookies } from "next/headers"
import { randomUUID } from "node:crypto"
import { VAULT_OWNER_HEADER } from "@/lib/vault-identity-shared"

/**
 * Saved wallet lists are tied to an opaque random id rather than a login, so
 * the vault remembers your wallets without an account.
 *
 * The id travels two ways. The client keeps a copy in localStorage and sends
 * it as the `x-vault-owner` header, because the app runs inside iframes and
 * webviews (v0 preview, Farcaster, Base app) where third-party cookies are
 * routinely blocked. The httpOnly cookie is kept as a fallback for browsers
 * that block storage but allow the cookie, and for the very first request
 * before the client has stored anything.
 */
const COOKIE = "tw_vault"
const ONE_YEAR = 60 * 60 * 24 * 365
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fromHeader(request: Request): string | null {
  const value = request.headers.get(VAULT_OWNER_HEADER)?.trim() ?? ""
  return UUID_RE.test(value) ? value.toLowerCase() : null
}

export async function getVaultOwnerKey(request: Request): Promise<string | null> {
  const header = fromHeader(request)
  if (header) return header
  const store = await cookies()
  return store.get(COOKIE)?.value ?? null
}

/** Returns the existing owner key or mints a new one. Always (re)sets the cookie as a best-effort backup. */
export async function ensureVaultOwnerKey(request: Request): Promise<string> {
  const key = (await getVaultOwnerKey(request)) ?? randomUUID()
  const store = await cookies()
  // SameSite=None so the cookie has a chance inside iframes and webviews.
  store.set(COOKIE, key, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    path: "/",
    maxAge: ONE_YEAR,
  })
  return key
}
