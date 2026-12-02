import { createHmac, timingSafeEqual } from "crypto"
import { walletToFid } from "@/lib/wallet-fid"

/**
 * Short-lived wallet session for wallet-only (SIWE) users. Stateless,
 * HMAC-SHA256-signed with SESSION_SECRET, stored in an httpOnly cookie.
 * Format: base64url(JSON{a,exp}).base64url(hmac)
 */
export const WALLET_SESSION_COOKIE = "bt_wallet_session"
export const WALLET_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60 // one signature per week, not per action

function secret(): string | null {
  const s = process.env.SESSION_SECRET
  return s && s.length >= 32 ? s : null
}

function sign(data: string, key: string): string {
  return createHmac("sha256", key).update(data).digest("base64url")
}

export function createWalletSessionToken(address: string): string | null {
  const key = secret()
  if (!key) return null
  const payload = Buffer.from(
    JSON.stringify({ a: address.toLowerCase(), exp: Math.floor(Date.now() / 1000) + WALLET_SESSION_TTL_SECONDS }),
  ).toString("base64url")
  return `${payload}.${sign(payload, key)}`
}

export function readWalletSession(token: string | undefined | null): { wallet: string; fid: number } | null {
  const key = secret()
  if (!key || !token) return null
  const [payload, mac] = token.split(".")
  if (!payload || !mac) return null
  const expected = Buffer.from(sign(payload, key))
  const given = Buffer.from(mac)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  try {
    const { a, exp } = JSON.parse(Buffer.from(payload, "base64url").toString())
    if (typeof a !== "string" || !/^0x[0-9a-f]{40}$/.test(a)) return null
    if (typeof exp !== "number" || exp < Math.floor(Date.now() / 1000)) return null
    // fid is a v2 hint only. Callers that key a row must use resolveWalletFid so
    // existing v1 accounts stay on their current id until the pending migration.
    return { wallet: a, fid: walletToFid(a) }
  } catch {
    return null
  }
}

/** Header fallback for webviews that drop third-party cookies (see lib/auth-fetch.ts). */
export const WALLET_SESSION_HEADER = "x-wallet-session"

/** Prefer the explicit webview/session token, validated by the same signature. */
export function selectWalletSession(
  cookieToken: string | null,
  headerToken: string | null,
): { wallet: string; fid: number } | null {
  // The current selected wallet stores this signed header token. A stale cookie
  // for another address must never outrank it, especially in embedded browsers.
  return readWalletSession(headerToken) ?? readWalletSession(cookieToken)
}

export function getWalletSession(request: Request): { wallet: string; fid: number } | null {
  const cookie = request.headers.get("cookie") || ""
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${WALLET_SESSION_COOKIE}=([^;]+)`))
  return selectWalletSession(
    m ? decodeURIComponent(m[1]) : null,
    request.headers.get(WALLET_SESSION_HEADER)?.trim() || null,
  )
}

export const walletSessionCookieOptions = {
  httpOnly: true,
  secure: true,
  // "none" so the cookie also works when the app is embedded (Base App / mini-app webviews)
  sameSite: "none" as const,
  // CHIPS: lets the cookie survive third-party-cookie blocking inside iframes.
  partitioned: true,
  path: "/",
  maxAge: WALLET_SESSION_TTL_SECONDS,
}
