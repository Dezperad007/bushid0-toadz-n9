/** @type {import('next').NextConfig} */

// Hosts allowed to embed the app in an iframe (Farcaster / Warpcast / Base app / Coinbase Wallet).
// Native webviews are not subject to frame-ancestors; this governs web clients.
const FRAME_ANCESTORS = [
  "'self'",
  "https://farcaster.xyz",
  "https://*.farcaster.xyz",
  "https://warpcast.com",
  "https://*.warpcast.com",
  "https://base.app",
  "https://*.base.app",
  "https://base.org",
  "https://*.base.org",
  "https://*.coinbase.com",
  "https://*.cbwallet.com",
].join(" ")

const csp = [
  "default-src 'self'",
  // Next.js inline bootstrap + wallet SDKs need inline/eval; tighten with nonces later.
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "connect-src 'self' https: wss:",
  "frame-src 'self' https:",
  "worker-src 'self' blob:",
  "media-src 'self' data: blob: https:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${FRAME_ANCESTORS}`,
  "upgrade-insecure-requests",
].join("; ")

// Tighter candidate policy, sent as Report-Only (not enforced). Violations show in
// the browser console; promote to enforcing once a session in each client is clean.
const cspReportOnly = csp
  .replace("script-src 'self' 'unsafe-inline' 'unsafe-eval' https:", "script-src 'self' 'unsafe-inline' https://vercel.live")
  .replace("frame-src 'self' https:", "frame-src 'self' https://*.coinbase.com https://*.walletconnect.com https://*.walletconnect.org https://verify.walletconnect.com https://auth.privy.io https://*.privy.io https://vercel.live")
  // upgrade-insecure-requests is ignored (with a console warning) in report-only mode; it stays in the enforced policy.
  .replace("; upgrade-insecure-requests", "")

const securityHeaders = [
  { key: "Content-Security-Policy-Report-Only", value: cspReportOnly },
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), clipboard-write=(self)",
  },
  // NOTE: no X-Frame-Options -- it would block the mini app iframe; frame-ancestors governs embedding.
]

const nextConfig = {
  poweredByHeader: false,
  // claim-image embeds its token artwork from disk (see app/api/claim-image).
  outputFileTracingIncludes: {
    "/api/claim-image": ["./public/tokens/**/*"],
    "/share/claim/og": ["./public/tokens/**/*"],
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Versioned background clip (bg-leaf-e7*.mp4): safe to cache for a year.
      { source: "/video/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ]
  },
}

export default nextConfig
