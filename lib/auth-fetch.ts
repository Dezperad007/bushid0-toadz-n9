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

// Per-wallet cache of server-signed session tokens, so switching back to (or
// reconnecting) a wallet that still has a valid 7-day session reuses it instead
// of asking for a new signature. Tokens are address-bound and HMAC-signed by the
// server; the client only reads the public payload ({a, exp}) to file them.
const CACHE_KEY = "bt_wallet_sessions"
const EXPIRY_MARGIN_SECONDS = 60

export function decodeWalletSessionToken(token: string): { address: string; exp: number } | null {
  try {
    const [payload] = token.split(".")
    if (!payload) return null
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/")
    const json = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)))
    if (typeof json?.a !== "string" || !/^0x[0-9a-f]{40}$/i.test(json.a) || typeof json?.exp !== "number") return null
    return { address: json.a.toLowerCase(), exp: json.exp }
  } catch {
    return null
  }
}

function readSessionCache(): Record<string, string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(CACHE_KEY) || "{}")
    const now = Math.floor(Date.now() / 1000)
    const live: Record<string, string> = {}
    for (const [addr, token] of Object.entries(raw ?? {})) {
      const d = typeof token === "string" ? decodeWalletSessionToken(token) : null
      if (d && d.address === addr && d.exp - EXPIRY_MARGIN_SECONDS > now) live[addr] = token as string
    }
    return live
  } catch {
    return {}
  }
}

function writeSessionCache(cache: Record<string, string>) {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch {
    /* storage blocked */
  }
}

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
  const decoded = decodeWalletSessionToken(token)
  if (decoded) writeSessionCache({ ...readSessionCache(), [decoded.address]: token })
}

/** Make this wallet's cached (unexpired) session the active one. Returns false if none. */
export function restoreWalletSessionToken(address: string): boolean {
  if (typeof window === "undefined") return false
  const token = readSessionCache()[address.toLowerCase()]
  if (!token) return false
  try {
    window.localStorage.setItem(STORAGE_KEY, token)
  } catch {
    /* fall through */
  }
  try {
    window.sessionStorage.setItem(STORAGE_KEY, token)
  } catch {
    /* ignore */
  }
  return true
}

/** Drop a cached session the server no longer accepts (e.g. expired or rotated secret). */
export function forgetWalletSessionToken(address: string) {
  if (typeof window === "undefined") return
  const cache = readSessionCache()
  delete cache[address.toLowerCase()]
  writeSessionCache(cache)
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

/** True when this wallet still has an unexpired cached SIWE token on the device. */
export function hasCachedWalletSession(address: string): boolean {
  if (typeof window === "undefined" || !address) return false
  const want = address.toLowerCase()
  const active = storedWalletSessionToken()
  const decodedActive = active ? decodeWalletSessionToken(active) : null
  if (decodedActive && decodedActive.address === want && decodedActive.exp - EXPIRY_MARGIN_SECONDS > Math.floor(Date.now() / 1000)) {
    return true
  }
  return !!readSessionCache()[want]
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
