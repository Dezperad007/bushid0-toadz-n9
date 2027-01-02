/**
 * Same-origin image proxy safety helpers.
 *
 * Proxying untrusted images on the app's own origin (bushidotoadz.world) must:
 *  1. Allowlist raster formats only via magic-byte sniffing (never SVG/HTML/XML),
 *     preventing same-origin SVG XSS that could steal sessionStorage tokens.
 *  2. Attach strict sandbox CSP + nosniff headers on every proxied response.
 *  3. Handle HTTP redirects manually and re-validate every hop to block SSRF
 *     to private IPs or disallowed origins.
 *
 * No server-only imports: tests load this file directly.
 */
const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|::1|\[::1\])/i

function hostIsBlocked(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, "")
  if (!h) return true
  if (h === "localhost" || h.endsWith(".local") || h === "::1" || h === "0.0.0.0") return true
  if (PRIVATE_HOST.test(h)) return true
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true
  return false
}

export const ALLOWED_RASTER_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
])

export const IMAGE_PROXY_SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

/**
 * Sniff raster image format strictly from magic bytes.
 * Returns null for SVG, XML, HTML, scripts, ICO, or unknown bytes.
 */
export function sniffRasterImageType(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 4) return null

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png"
  }

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg"
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "image/gif"
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp"
  }

  // AVIF: ISO BMFF ftyp box with avif or avis brand
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const header = new TextDecoder("ascii", { fatal: false }).decode(
      bytes.slice(8, Math.min(bytes.length, 32)),
    )
    if (header.includes("avif") || header.includes("avis")) {
      return "image/avif"
    }
  }

  return null
}

/**
 * Safe redirect validator for IPFS gateway hops: HTTPS only, no credentials,
 * and never a private/loopback/link-local host.
 */
export function isSafeGatewayRedirectUrl(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== "https:") return false
  if (parsed.username || parsed.password) return false
  return !hostIsBlocked(parsed.hostname)
}

export type SafeFetchResult =
  | { ok: true; response: Response; finalUrl: string; hops: number }
  | { ok: false; reason: "unsafe_url" | "too_many_redirects" | "invalid_redirect" | "fetch_error" }

export async function fetchSafeWithRedirects(
  initialUrl: string,
  options: {
    validateUrl: (url: string) => boolean
    maxHops?: number
    init?: RequestInit
    fetchImpl?: typeof fetch
  },
): Promise<SafeFetchResult> {
  const { validateUrl, maxHops = 2, init = {}, fetchImpl = fetch } = options
  let currentUrl = initialUrl
  if (!validateUrl(currentUrl)) {
    return { ok: false, reason: "unsafe_url" }
  }

  for (let hop = 0; hop <= maxHops; hop++) {
    let response: Response
    try {
      response = await fetchImpl(currentUrl, {
        ...init,
        redirect: "manual",
      })
    } catch {
      return { ok: false, reason: "fetch_error" }
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location")
      if (!location) {
        return { ok: false, reason: "invalid_redirect" }
      }
      if (hop >= maxHops) {
        return { ok: false, reason: "too_many_redirects" }
      }
      let nextUrl: string
      try {
        nextUrl = new URL(location, currentUrl).toString()
      } catch {
        return { ok: false, reason: "invalid_redirect" }
      }
      if (!validateUrl(nextUrl)) {
        return { ok: false, reason: "unsafe_url" }
      }
      currentUrl = nextUrl
      continue
    }

    return { ok: true, response, finalUrl: currentUrl, hops: hop }
  }

  return { ok: false, reason: "too_many_redirects" }
}

/**
 * Read a Response body into a Uint8Array while enforcing a strict byte ceiling,
 * even when upstream omits or spoofs Content-Length.
 */
export async function readResponseBytesLimited(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | "too_large"> {
  const declaredLen = Number(response.headers.get("content-length") ?? 0)
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return "too_large"
  }
  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer())
    return buf.length > maxBytes ? "too_large" : buf
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return "too_large"
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}
