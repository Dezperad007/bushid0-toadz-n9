import { createPrivateKey, randomBytes, sign as cryptoSign, type KeyObject } from "crypto"

/**
 * Auth headers for the Base Dashboard notifications API (dashboard.base.org).
 *
 * The original scheme was `x-api-key: <Settings > API Key>`. In November 2026 the
 * gateway began answering every call with 401 "cdp access token is required"
 * (with or without that header), i.e. it now sits behind Coinbase Developer
 * Platform auth, which uses a short-lived JWT signed by a CDP Secret API key
 * (`Authorization: Bearer <jwt>`).
 *
 * Modes, picked from the environment (nothing here ever logs a value):
 *   - BASE_NOTIFICATIONS_CDP_KEY_ID + BASE_NOTIFICATIONS_CDP_KEY_SECRET: sign a
 *     CDP JWT per request (Ed25519 base64 secret, or an ES256 PEM key).
 *   - BASE_NOTIFICATIONS_BEARER_TOKEN: a ready-made bearer token (short-lived).
 *   - BASE_NOTIFICATIONS_API_KEY: the legacy x-api-key header. Also sent in
 *     addition to the modes above when present.
 */

export const DASHBOARD_HOST = "dashboard.base.org"

type Env = Record<string, string | undefined>

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex")

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url")
}

function loadKey(secret: string): { key: KeyObject; alg: "EdDSA" | "ES256" } {
  const trimmed = secret.trim().replace(/\\n/g, "\n")
  if (trimmed.includes("BEGIN")) return { key: createPrivateKey(trimmed), alg: "ES256" }
  const raw = Buffer.from(trimmed, "base64")
  if (raw.length !== 64 && raw.length !== 32) throw new Error("CDP key secret is not a base64 Ed25519 key or a PEM key")
  const seed = raw.subarray(0, 32)
  return { key: createPrivateKey({ key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]), format: "der", type: "pkcs8" }), alg: "EdDSA" }
}

export function createCdpJwt(
  params: { keyId: string; keySecret: string; method: string; path: string; host?: string; ttlSeconds?: number; now?: number },
): string {
  const { key, alg } = loadKey(params.keySecret)
  const now = Math.floor((params.now ?? Date.now()) / 1000)
  const header = { alg, kid: params.keyId, typ: "JWT", nonce: randomBytes(16).toString("hex") }
  const payload = {
    sub: params.keyId,
    iss: "cdp",
    nbf: now,
    exp: now + (params.ttlSeconds ?? 120),
    uris: [`${params.method.toUpperCase()} ${params.host ?? DASHBOARD_HOST}${params.path}`],
  }
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`
  const signature = alg === "ES256"
    ? cryptoSign("sha256", Buffer.from(signingInput), { key, dsaEncoding: "ieee-p1363" })
    : cryptoSign(null, Buffer.from(signingInput), key)
  return `${signingInput}.${b64url(signature)}`
}

export type NotificationsAuthMode = "cdp-jwt" | "bearer-token" | "api-key" | "none"

export function notificationsAuthMode(env: Env = process.env): NotificationsAuthMode {
  if (env.BASE_NOTIFICATIONS_CDP_KEY_ID && env.BASE_NOTIFICATIONS_CDP_KEY_SECRET) return "cdp-jwt"
  if (env.BASE_NOTIFICATIONS_BEARER_TOKEN) return "bearer-token"
  if (env.BASE_NOTIFICATIONS_API_KEY) return "api-key"
  return "none"
}

/** Headers for one request to `https://dashboard.base.org<path>`. Throws if no credential is configured. */
export function notificationsAuthHeaders(method: string, path: string, env: Env = process.env): Record<string, string> {
  const headers: Record<string, string> = {}
  const mode = notificationsAuthMode(env)
  if (mode === "none") throw new Error("No Base notifications credential is configured")
  if (mode === "cdp-jwt") {
    headers.Authorization = `Bearer ${createCdpJwt({
      keyId: env.BASE_NOTIFICATIONS_CDP_KEY_ID!,
      keySecret: env.BASE_NOTIFICATIONS_CDP_KEY_SECRET!,
      method,
      path,
    })}`
  } else if (mode === "bearer-token") {
    headers.Authorization = `Bearer ${env.BASE_NOTIFICATIONS_BEARER_TOKEN}`
  }
  if (env.BASE_NOTIFICATIONS_API_KEY) headers["x-api-key"] = env.BASE_NOTIFICATIONS_API_KEY
  return headers
}
