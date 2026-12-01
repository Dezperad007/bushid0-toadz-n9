/**
 * Tells a smart wallet apart from other contracts, from a few cheap read-only probes.
 * Pure module (no imports) so node tests can load it; the probes run in
 * app/api/wallet/recipient/route.ts.
 *
 * A recipient is a smart wallet when any of these hold:
 *  1. EIP-7702: its code is the delegation designator 0xef0100 + 20-byte address
 *     (a normal wallet that has been upgraded).
 *  2. Its ERC-1967 implementation slot points at a known smart-wallet implementation
 *     (Coinbase Smart Wallet).
 *  3. It answers entryPoint() with an address (an ERC-4337 account) or getThreshold()
 *     (a Safe), AND it has no ERC-20 decimals()/symbol(). Tokens never pass this.
 * Everything else with code stays a "contract" and keeps the red warning + tick box.
 */

export const ERC1967_IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"

/** Known smart-wallet implementations behind ERC-1967 proxies on Base (lowercase). */
export const KNOWN_SMART_WALLET_IMPLEMENTATIONS: Record<string, string> = {
  // Coinbase Smart Wallet (implementation used by its factory proxies; verified on Base).
  "0x000100abaad02f1cfc8bbe32bd5a564817339e72": "Coinbase Smart Wallet",
}

export type RecipientKind = "wallet" | "delegated" | "smart-wallet" | "contract"

export type CodeProbe = {
  /** eth_getCode result. */
  code: string | null | undefined
  /** Raw 32-byte value of the ERC-1967 implementation slot, if read. */
  implementationSlot?: string | null
  /** entryPoint() result, or null when it reverted / was not read. */
  entryPoint?: string | null
  /** getThreshold() succeeded (Safe). */
  hasThreshold?: boolean
  /** decimals() or symbol() succeeded (looks like a token). */
  looksLikeToken?: boolean
}

export type RecipientClass = { kind: RecipientKind; label: string | null }

const ZERO = /^0x0*$/i

export function isDelegationCode(code: string | null | undefined): boolean {
  return !!code && /^0xef0100[0-9a-f]{40}$/i.test(code)
}

/** Address in the low 20 bytes of a 32-byte storage word, lowercase; null if empty. */
export function slotToAddress(word: string | null | undefined): string | null {
  if (!word || !/^0x[0-9a-f]+$/i.test(word) || ZERO.test(word)) return null
  const hex = word.slice(2).padStart(64, "0")
  return `0x${hex.slice(24).toLowerCase()}`
}

/** True when the code is non-empty and is not an EIP-7702 designator (needs the extra probes). */
export function needsContractProbe(code: string | null | undefined): boolean {
  return !!code && code !== "0x" && !isDelegationCode(code)
}

export function classifyRecipientCode(p: CodeProbe): RecipientClass {
  const code = p.code
  if (!code || code === "0x") return { kind: "wallet", label: null }
  if (isDelegationCode(code)) return { kind: "delegated", label: "Upgraded wallet (EIP-7702)" }
  const impl = slotToAddress(p.implementationSlot)
  if (impl && KNOWN_SMART_WALLET_IMPLEMENTATIONS[impl]) return { kind: "smart-wallet", label: KNOWN_SMART_WALLET_IMPLEMENTATIONS[impl] }
  if (!p.looksLikeToken) {
    if (p.entryPoint && /^0x[0-9a-f]{40}$/i.test(p.entryPoint) && !ZERO.test(p.entryPoint)) return { kind: "smart-wallet", label: "Smart wallet" }
    if (p.hasThreshold) return { kind: "smart-wallet", label: "Safe" }
  }
  return { kind: "contract", label: null }
}
