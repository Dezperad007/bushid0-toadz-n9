/**
 * Client-side authenticated fetch.
 *
 * - Inside a Farcaster mini app: attaches a Quick Auth JWT (Authorization: Bearer)
 *   via sdk.quickAuth.fetch.
 * - Wallet-only (SIWE) users: the server sets an httpOnly SameSite=None; Secure;
 *   Partitioned cookie, but many embedded webviews still drop third-party
 *   cookies. As a fallback the SIWE verify response also returns the signed
 *   session token, which we keep in sessionStorage and send as the
 *   `X-Wallet-Session` header. (Trade-off: readable by page script, so it is
 *   short-lived -- 12h -- and scoped to the tab session.)
 */
export const WALLET_SESSION_HEADER = "x-wallet-session"
const STORAGE_KEY = "bt_wallet_session"

export function storeWalletSessionToken(token: unknown) {
  if (typeof token !== "string" || !token) return
  try {
    window.sessionStorage.setItem(STORAGE_KEY, token)
  } catch {
    /* storage blocked: cookie is the only channel */
  }
}

export function clearWalletSessionToken() {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

function storedWalletSessionToken(): string | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function withWalletSession(init: RequestInit): RequestInit {
  const headers = new Headers(init.headers)
  const token = storedWalletSessionToken()
  if (token && !headers.has(WALLET_SESSION_HEADER)) headers.set(WALLET_SESSION_HEADER, token)
  return { credentials: "include", ...init, headers }
}

/** fetch() carrying the wallet session (cookie + header fallback). */
export function walletFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, withWalletSession(init))
}

export async function authFetch(sdk: any, url: string, init: RequestInit = {}): Promise<Response> {
  const qa = sdk?.quickAuth
  if (qa && typeof qa.fetch === "function") {
    try {
      return await qa.fetch(url, withWalletSession(init))
    } catch (err) {
      console.warn("[authFetch] quickAuth.fetch failed, falling back to fetch:", err)
    }
  }
  return walletFetch(url, init)
}
