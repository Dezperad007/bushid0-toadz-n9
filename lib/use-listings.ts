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
      fetch(`/api/tokens/verify?addresses=${c.join(",")}`, { signal: AbortSignal.timeout(20_000) })
        .then((r): Promise<{ listings?: Record<string, Listing> }> => (r.ok ? r.json() : Promise.resolve({})))
        .then((j) => j.listings ?? {})
        .catch(() => ({})),
    ),
  )
  const listings: Record<string, Listing> = Object.assign({}, ...parts)
  // Never leave a row on the "checking" dot: anything that failed, timed out or
  // was over the cap settles as "not checked" on every source => Unverified.
  for (const a of addrs) {
    if (!listings[a]) listings[a] = { coinbase: null, coingecko: null, cmc: null, dexscreener: null }
  }
  return { listings }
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
