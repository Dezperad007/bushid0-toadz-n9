/**
 * Pin a Farcaster-authenticated chat wallet to addresses verified for that FID.
 *
 * Lookup sources (when configured):
 *  - Neynar `/v2/farcaster/user/bulk` (`NEYNAR_API_KEY`): custody + verified ETH addresses
 *  - Farcaster primary-address API (no key): the FID's primary Ethereum address
 *  - The app profile row for that FID (`wallet_address`, `custody_address`)
 *
 * Safe fallback when Farcaster lookup is not configured (no NEYNAR_API_KEY) AND
 * the primary-address lookup also fails: accept a well-formed client wallet so
 * chat still works, and log that the address was not pinned. When lookup *is*
 * configured, an address that is not in the verified/profile set is rejected.
 *
 * No imports: tests load this file directly.
 */

const ADDR = /^0x[0-9a-fA-F]{40}$/

export function normalizeEthAddress(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return ADDR.test(trimmed) ? trimmed.toLowerCase() : null
}

export function uniqueAddresses(values: unknown[]): string[] {
  const out: string[] = []
  for (const v of values) {
    const a = normalizeEthAddress(v)
    if (a && !out.includes(a)) out.push(a)
  }
  return out
}

export type FarcasterWalletLookup = {
  addresses: string[]
  /** True when NEYNAR_API_KEY is set, so verified-address lookup is expected to work. */
  lookupConfigured: boolean
  /** True when at least one remote lookup returned usable addresses. */
  lookupOk: boolean
}

export type PinWalletResult =
  | { ok: true; wallet: string; pinned: boolean; fallback: boolean }
  | { ok: false; status: 400 | 403; error: string }

export function pinFarcasterWallet(opts: {
  requested: unknown
  verified: string[]
  profileWallets?: string[]
  lookupConfigured: boolean
}): PinWalletResult {
  const requested = normalizeEthAddress(opts.requested)
  const allowed = uniqueAddresses([...(opts.verified ?? []), ...(opts.profileWallets ?? [])])

  if (allowed.length > 0) {
    if (requested && allowed.includes(requested)) {
      return { ok: true, wallet: requested, pinned: true, fallback: false }
    }
    if (requested && !allowed.includes(requested)) {
      return { ok: false, status: 403, error: "Wallet address is not verified for this Farcaster account" }
    }
    return { ok: true, wallet: allowed[0], pinned: true, fallback: false }
  }

  // Lookup configured but returned nothing: do not trust a client-supplied wallet.
  if (opts.lookupConfigured) {
    return { ok: false, status: 403, error: "No verified wallet found for this Farcaster account" }
  }

  // Lookup not configured and no profile wallet: documented fallback.
  if (requested) {
    return { ok: true, wallet: requested, pinned: false, fallback: true }
  }
  return { ok: false, status: 400, error: "Wallet address required" }
}

type FetchLike = (input: string, init?: { headers?: Record<string, string> }) => Promise<{
  ok: boolean
  json: () => Promise<any>
}>

/** Collect verified wallets for a Farcaster FID. Never throws. */
export async function lookupFarcasterVerifiedWallets(
  fid: number,
  opts: { apiKey?: string | null; fetchImpl?: FetchLike } = {},
): Promise<FarcasterWalletLookup> {
  const apiKey = opts.apiKey === undefined ? process.env.NEYNAR_API_KEY : opts.apiKey
  const lookupConfigured = Boolean(apiKey && String(apiKey).trim())
  const fetchImpl = opts.fetchImpl ?? (fetch as unknown as FetchLike)
  const found: unknown[] = []
  let lookupOk = false

  if (lookupConfigured) {
    try {
      const res = await fetchImpl(`https://api.neynar.com/v2/farcaster/user/bulk?fids=${fid}`, {
        headers: { accept: "application/json", api_key: String(apiKey) },
      })
      if (res.ok) {
        const data = await res.json()
        const user = data?.users?.[0]
        if (user) {
          lookupOk = true
          found.push(user.custody_address)
          for (const a of user.verifications ?? []) found.push(a)
          for (const a of user.verified_addresses?.eth_addresses ?? []) found.push(a)
        }
      }
    } catch {
      /* try the public primary-address endpoint next */
    }
  }

  try {
    const res = await fetchImpl(`https://api.farcaster.xyz/fc/primary-address?fid=${fid}&protocol=ethereum`)
    if (res.ok) {
      const data = await res.json()
      const primary = data?.result?.address?.address
      if (primary) {
        lookupOk = true
        found.push(primary)
      }
    }
  } catch {
    /* leave lookupOk as-is */
  }

  return { addresses: uniqueAddresses(found), lookupConfigured, lookupOk }
}
