import { timingSafeEqual } from "crypto"

/**
 * Server-to-server / operator authentication for routes that can move value
 * (distribute tokens, award points on-chain, run batch payouts).
 *
 * The secret is a dedicated env var. It is deliberately NOT derived from the
 * distribution wallet's private key: a derived secret travels in HTTP headers
 * and request logs, which would leak key material.
 */
export function getInternalSecret(): string | null {
  const secret = process.env.INTERNAL_SECRET || process.env.ADMIN_SECRET || process.env.CRON_SECRET
  return secret && secret.length >= 16 ? secret : null
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

/**
 * Returns true when the request carries the internal secret via
 * `Authorization: Bearer <secret>` or `X-Internal-Auth: <secret>`.
 * If no secret is configured, every request is rejected (fail closed).
 */
export function isInternalRequest(request: Request): boolean {
  const secret = getInternalSecret()
  if (!secret) return false

  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim()
  const header = request.headers.get("x-internal-auth")?.trim()

  return (!!bearer && safeEqual(bearer, secret)) || (!!header && safeEqual(header, secret))
}

export function internalAuthHeaders(): Record<string, string> {
  const secret = getInternalSecret()
  return secret ? { "X-Internal-Auth": secret } : {}
}
