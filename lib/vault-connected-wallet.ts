/**
 * Vault identity: prefer the live connected wallet so a header switch updates
 * holdings immediately. The `?wallet=` query param is only a fallback when no
 * live wallet is connected (full navigation can drop SDK context).
 *
 * No imports: tests load this file directly.
 */

export function resolveVaultConnectedAddress(opts: {
  liveWallet?: string | null
  paramWallet?: string | null
  farcasterVerification?: string | null
}): string | null {
  const live = typeof opts.liveWallet === "string" ? opts.liveWallet.trim() : ""
  if (live) return live
  const param = typeof opts.paramWallet === "string" ? opts.paramWallet.trim() : ""
  if (param) return param
  const fc = typeof opts.farcasterVerification === "string" ? opts.farcasterVerification.trim() : ""
  return fc || null
}
