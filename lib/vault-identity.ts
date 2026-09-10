import { cookies } from "next/headers"
import { randomUUID } from "node:crypto"

/**
 * Saved wallet lists are tied to an opaque id in an httpOnly cookie rather
 * than a login, so the vault remembers your wallets without an account.
 * The id is random and never exposed to page scripts, so it can't be guessed
 * or lifted from the URL like a fid or address could.
 */
const COOKIE = "tw_vault"
const ONE_YEAR = 60 * 60 * 24 * 365

export async function getVaultOwnerKey(): Promise<string | null> {
  const store = await cookies()
  return store.get(COOKIE)?.value ?? null
}

/** Returns the existing owner key or mints a new one and sets the cookie. */
export async function ensureVaultOwnerKey(): Promise<string> {
  const store = await cookies()
  const existing = store.get(COOKIE)?.value
  if (existing) return existing
  const fresh = randomUUID()
  // SameSite=None so the cookie survives inside the Farcaster / Base app webviews and iframes.
  store.set(COOKIE, fresh, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    path: "/",
    maxAge: ONE_YEAR,
  })
  return fresh
}
