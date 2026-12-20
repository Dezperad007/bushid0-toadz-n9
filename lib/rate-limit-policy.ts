/**
 * Routes where the shared (cross-instance) rate limit must FAIL CLOSED: if the
 * limiter store is configured but errors or times out, the request is refused
 * with 503 instead of silently falling back to the per-instance limiter.
 * Only state-changing methods; GETs and every other route keep failing open.
 * When the store is not configured at all (local dev, a Preview without the
 * service key) the in-memory limiter is used, so nothing is locked out.
 */
export const FAIL_CLOSED_PREFIXES = [
  "/api/auth/claim",
  "/api/auth/siwe",
  "/api/auth/points",
  "/api/share-claim",
  "/api/save-notification-token",
  "/api/toad-agent",
  "/api/game-stats",
] as const

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"])

export function shouldFailClosed(pathname: string, method: string): boolean {
  if (!MUTATING.has(method.toUpperCase())) return false
  return FAIL_CLOSED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"))
}

/** Timeout for the shared limiter on fail-closed routes (a bit more patient). */
export const FAIL_CLOSED_TIMEOUT_MS = 1_500
