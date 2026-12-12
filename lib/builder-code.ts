/**
 * Base Builder Code for bushidotoadz.world (ERC-8021 transaction attribution).
 *
 * The code is public (it ends up in every attributed transaction's calldata), so it is
 * hardcoded. NEXT_PUBLIC_BUILDER_CODE can override it; anything that is not shaped like
 * "bc_xxxx" is ignored so a bad env value can never produce a malformed suffix.
 * Base Dashboard: Settings > Project Settings > Builder Code.
 * Docs: https://docs.base.org/specifications/builder-codes/for-app-developers
 */
import { Attribution } from "ox/erc8021"

const DEFAULT_BUILDER_CODE = "bc_gnsmr70u"
const envCode = (process.env.NEXT_PUBLIC_BUILDER_CODE || "").trim()
export const BUILDER_CODE: string = /^bc_[a-z0-9]{4,32}$/.test(envCode) ? envCode : DEFAULT_BUILDER_CODE

/** The full ERC-8021 suffix: codes + length byte + schema id 0 + the 16-byte 0x8021... marker. */
export const DATA_SUFFIX = Attribution.toDataSuffix({ codes: [BUILDER_CODE] }) as `0x${string}`

/** The last 16 bytes of every ERC-8021 suffix. */
export const ERC_8021_MARKER = "80218021802180218021802180218021"

/** EIP-5792 wallet_sendCalls capability. optional:true lets wallets that don't know it ignore it. */
export const DATA_SUFFIX_CAPABILITY = { dataSuffix: { value: DATA_SUFFIX, optional: true } } as const

/** True when this calldata already ends with an ERC-8021 suffix. */
export function hasBuilderSuffix(data: string): boolean {
  return data.toLowerCase().endsWith(ERC_8021_MARKER)
}

/**
 * Append the builder-code suffix to contract-call calldata (swap, approve, ERC-20 transfer).
 * Empty calldata ("" or "0x", i.e. a plain native ETH transfer) is returned untouched: adding data to a
 * transfer whose recipient is a contract or an EIP-7702 account can make it revert.
 * Safe to call twice (a suffix is never added on top of a suffix).
 */
export function appendBuilderAttribution(data: string): string {
  if (!data || data === "0x" || data.length <= 2) return data
  const d = data.startsWith("0x") ? data : `0x${data}`
  if (hasBuilderSuffix(d)) return d
  return d + DATA_SUFFIX.slice(2)
}

/**
 * Register an agent wallet with Base.dev and get a Builder Code (operator-only one-time setup, used by
 * /api/agent/register-builder-code). Not needed for the app's own code above.
 */
export async function registerForBuilderCode(walletAddress: string): Promise<string | null> {
  try {
    const response = await fetch('https://api.base.dev/v1/agents/builder-codes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ walletAddress }),
    })

    if (!response.ok) {
      console.error('[v0] Failed to register for builder code:', response.status)
      return null
    }

    const data = await response.json()
    return data.builderCode
  } catch (error) {
    console.error('[v0] Error registering for builder code:', error)
    return null
  }
}
