// Wallet blocklist - addresses that have exploited the contract
// These addresses are blocked from ALL claim operations

export const BLOCKED_WALLETS: Set<string> = new Set([
  // chickenattack.base.eth - drained contract tokens by calling claim() directly on-chain
  "0x277c74f45724945b2066f305fcb5a609312390e2",
])

// Also block by ENS name pattern
export const BLOCKED_ENS_PATTERNS: string[] = [
  "chickenattack",
]

export function isWalletBlocked(address: string): boolean {
  if (!address) return false
  const normalized = address.toLowerCase()
  return BLOCKED_WALLETS.has(normalized)
}

// Add a wallet to the blocklist at runtime
export function blockWallet(address: string): void {
  if (!address) return
  BLOCKED_WALLETS.add(address.toLowerCase())
}
