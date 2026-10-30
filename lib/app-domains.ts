// Hostnames this app is served from. Primary first. Client-safe (no server imports).
export const PRIMARY_HOST = "bushidotoadz.world"
export const PRIMARY_URL = `https://${PRIMARY_HOST}`
export const APP_HOSTS = [PRIMARY_HOST, "www.bushidotoadz.world", "toadtracker.vercel.app", "bushid0toadtracker.vercel.app"]

function envHost(): string {
  const c = process.env.QUICK_AUTH_DOMAIN || process.env.NEXT_PUBLIC_BASE_URL || PRIMARY_URL
  try { return new URL(c.startsWith("http") ? c : `https://${c}`).hostname } catch { return PRIMARY_HOST }
}

/** Host the request was made to (proxy-aware), lowercased, port stripped. */
export function requestHost(request: Request): string {
  const h = request.headers.get("x-forwarded-host") || request.headers.get("host") || new URL(request.url).host
  return h.split(",")[0].trim().toLowerCase().replace(/:\d+$/, "")
}

/** Domain to bind auth (Quick Auth / SIWE) to: the request host if it is one of ours, else the env default. */
export function authDomainFor(request: Request): string {
  const h = requestHost(request)
  return APP_HOSTS.includes(h) ? h : envHost()
}

/** Auth domain on the client: current host if ours, else env/primary. */
export function clientAuthOrigin(): string {
  if (typeof window !== "undefined" && APP_HOSTS.includes(window.location.hostname)) return window.location.origin
  return process.env.NEXT_PUBLIC_BASE_URL || (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000")
}

export function isAllowedSiweDomain(domain: string): boolean {
  const d = domain.toLowerCase()
  return APP_HOSTS.includes(d) || d === envHost() || (process.env.NODE_ENV !== "production" && d === "localhost")
}
