import { APP_HOSTS } from "./app-domains"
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
 *   server-expiring after 7 days.)
 */
export const WALLET_SESSION_HEADER = "x-wallet-session"
const STORAGE_KEY = "bt_wallet_session"

export function storeWalletSessionToken(token: unknown) {
  if (typeof token !== "string" || !token) return
  try {
    window.localStorage.setItem(STORAGE_KEY, token)
  } catch {
    /* fall through */
  }
  try {
    window.sessionStorage.setItem(STORAGE_KEY, token)
  } catch {
    /* storage blocked: cookie is the only channel */
  }
}

export function clearWalletSessionToken() {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY)
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

function storedWalletSessionToken(): string | null {
  try {
    if (typeof window === "undefined") return null
    // localStorage so the (server-expiring, 7-day) session survives tab reloads
    return window.localStorage.getItem(STORAGE_KEY) || window.sessionStorage.getItem(STORAGE_KEY)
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

export type AuthVia = "quickauth" | "wallet"

/**
 * Quick Auth first (mini apps); on throw (e.g. domain mismatch) or 401, falls
 * back to the wallet-session path. Reports which path produced the response.
 */
export async function authFetchDetailed(
  sdk: any,
  url: string,
  init: RequestInit = {},
): Promise<{ res: Response; via: AuthVia }> {
  const qa = sdk?.quickAuth
  if (qa && typeof qa.fetch === "function") {
    try {
      const res = await qa.fetch(url, withWalletSession(init))
      if (res.status !== 401) return { res, via: "quickauth" }
      console.warn("[authFetch] Quick Auth request returned 401; falling back to wallet session", {
        host: typeof window !== "undefined" ? window.location.hostname : undefined,
      })
    } catch (err) {
      const host = typeof window !== "undefined" ? window.location.hostname : undefined
      const known = host ? APP_HOSTS.includes(host) : true
      console.warn(
        `[authFetch] quickAuth.fetch failed${known ? "" : ` (domain mismatch: ${host} not in APP_HOSTS)`}; falling back to wallet session:`,
        err,
      )
    }
  }
  return { res: await walletFetch(url, init), via: "wallet" }
}

export async function authFetch(sdk: any, url: string, init: RequestInit = {}): Promise<Response> {
  return (await authFetchDetailed(sdk, url, init)).res
}
