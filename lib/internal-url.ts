/**
 * Resolve the correct origin for INTERNAL self-fetches (API route -> API route
 * in this same app).
 *
 * Why this exists: behind HTTPS proxies (v0 preview / some hosts), the incoming
 * request's origin reports `https://localhost:3000`, but the local server only
 * speaks plain HTTP. Fetching https against it fails with
 * ERR_SSL_PACKET_LENGTH_TOO_LONG, breaking any route that forwards to another
 * route (points, agent tools, etc). In production (real domain) the origin is
 * correct and is returned unchanged, which keeps preview deployments hitting
 * their own code instead of a hardcoded production URL.
 */
export function internalOrigin(requestUrl: string | URL): string {
  const u = typeof requestUrl === "string" ? new URL(requestUrl) : requestUrl
  const host = u.hostname
  if ((host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") && u.protocol === "https:") {
    return `http://${u.host}`
  }
  return u.origin
}
