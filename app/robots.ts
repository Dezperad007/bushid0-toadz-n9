import type { MetadataRoute } from "next"

const BASE = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

export default function robots(): MetadataRoute.Robots {
  // Social crawlers fetch the card image as a separate URL. Keep /api/ closed,
  // but allow the claim-card paths those crawlers must read.
  const claimCards = ["/api/claim-image", "/share/claim/og"]
  return {
    rules: [
      {
        userAgent: "Twitterbot",
        allow: ["/", ...claimCards],
        disallow: ["/admin"],
      },
      {
        userAgent: "facebookexternalhit",
        allow: ["/", ...claimCards],
        disallow: ["/admin"],
      },
      {
        userAgent: "*",
        allow: ["/", ...claimCards],
        disallow: ["/api/", "/admin"],
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
    host: BASE,
  }
}
