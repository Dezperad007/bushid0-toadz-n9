"use client"
import useSWR from "swr"
import type { Listing } from "./token-trust"

// Server caps 100 per call; keep URLs short and run chunks in parallel.
async function fetchChunked(key: string): Promise<{ listings: Record<string, Listing> }> {
  const addrs = key.slice("listings:".length).split(",")
  const chunks: string[][] = []
  for (let i = 0; i < addrs.length && i < 400; i += 60) chunks.push(addrs.slice(i, i + 60))
  const parts = await Promise.all(
    chunks.map((c) =>
      fetch(`/api/tokens/verify?addresses=${c.join(",")}`)
        .then((r) => r.json())
        .then((j) => j.listings ?? {})
        .catch(() => ({})),
    ),
  )
  return { listings: Object.assign({}, ...parts) }
}

/** Client hook: per-source listing status for a set of Base token addresses. */
export function useListings(addresses: (string | null | undefined)[]): Record<string, Listing> {
  const key = Array.from(new Set(addresses.filter(Boolean).map((a) => a!.toLowerCase()))).sort().join(",")
  const { data } = useSWR<{ listings: Record<string, Listing> }>(
    key ? `listings:${key}` : null,
    fetchChunked,
    { revalidateOnFocus: false, dedupingInterval: 600_000, keepPreviousData: true },
  )
  return data?.listings ?? {}
}
export const lk = (m: Record<string, Listing>, a?: string | null) => (a ? m[a.toLowerCase()] : undefined)
