import type { MetadataRoute } from "next"

const BASE = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

export default function robots(): MetadataRoute.Robots {
  // Keep /api/ closed for every crawler. Claim cards stay fetchable because
  // Allow: /api/claim-image is a longer match than Disallow: /api/.
  const claimCards = ["/api/claim-image", "/share/claim/og"]
  const closed = ["/api/", "/admin"]
  return {
    rules: [
      {
        userAgent: "Twitterbot",
        allow: ["/", ...claimCards],
        disallow: closed,
      },
      {
        userAgent: "facebookexternalhit",
        allow: ["/", ...claimCards],
        disallow: closed,
      },
      {
        userAgent: "*",
        allow: ["/", ...claimCards],
        disallow: closed,
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
    host: BASE,
  }
}
