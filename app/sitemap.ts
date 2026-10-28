import type { MetadataRoute } from "next"

const BASE = process.env.NEXT_PUBLIC_BASE_URL || "https://bushid0toadtracker.vercel.app"

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date()
  return ["", "/leaderboard", "/game", "/vault", "/notifications"].map((path) => ({
    url: `${BASE}${path}`,
    lastModified: now,
    changeFrequency: path === "/leaderboard" ? "hourly" : "weekly",
    priority: path === "" ? 1 : 0.7,
  }))
}
