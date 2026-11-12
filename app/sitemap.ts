import type { MetadataRoute } from "next"

const BASE = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

export default function sitemap(): MetadataRoute.Sitemap {
  // Day granularity, fixed at build time: crawlers see a stable value instead of a new timestamp per request/deploy minute.
  const now = new Date(new Date().toISOString().slice(0, 10))
  return ["", "/leaderboard", "/game", "/vault"].map((path) => ({
    url: `${BASE}${path}`,
    lastModified: now,
    changeFrequency: path === "/leaderboard" ? "hourly" : "weekly",
    priority: path === "" ? 1 : 0.7,
  }))
}
