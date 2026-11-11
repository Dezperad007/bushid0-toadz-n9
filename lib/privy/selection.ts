export type PrivySelection = {
  address: string
  connectedAt: number
  embedded?: boolean
  isEmbedded?: boolean
  walletClientType?: string
}

/** Selection is deterministic. A restored wallet must precede a 30-second
 * new-connection preference, otherwise reconnect can undo the user's choice. */
export function choosePrivyWallet<T extends PrivySelection>(
  wallets: readonly T[],
  identity: { currentAddress: string | null; rememberedAddress?: string | null; wagmiAddress?: string | null; now: number },
): T | null {
  if (!wallets.length) return null
  const find = (address?: string | null) => address
    ? wallets.find((wallet) => wallet.address.toLowerCase() === address.toLowerCase()) ?? null
    : null
  const newest = [...wallets].sort((a, b) => b.connectedAt - a.connectedAt)[0]
  // A new wallet is a deliberate choice, except for the ordinary page restore.
  if (identity.currentAddress) return find(identity.currentAddress)
  const remembered = find(identity.rememberedAddress)
  // Only a genuinely new wallet outranks the remembered selection. A connector
  // can refresh the existing wallet's connectedAt field during restoration; that
  // must not switch accounts or issue a fresh signature on every reload.
  if (newest.connectedAt > identity.now - 30_000 && newest.address.toLowerCase() !== remembered?.address.toLowerCase()) return newest
  if (remembered) return remembered
  if (newest.connectedAt > identity.now - 30_000) return newest
  return remembered ?? find(identity.wagmiAddress) ?? wallets.find((wallet) => !(wallet.embedded ?? wallet.isEmbedded ?? wallet.walletClientType?.startsWith("privy"))) ?? wallets[0]
}

/** After an explicit Connect / "Connect another wallet", only the wallet the
 * user picked in the modal may be adopted: the one Privy's success callback
 * names, or (fallback) a wallet whose connection is newer than the click.
 * A stale, still-remembered connector is never adopted. */
export const ONBOARDING_WINDOW_MS = 180_000
/** Google/social login leaves the page and comes back via a redirect, which can
 * take minutes (account picker, 2FA). A resumed onboarding gets a longer window. */
export const OAUTH_RETURN_WINDOW_MS = 15 * 60_000
export function chooseAdoptionTarget<T extends PrivySelection>(
  wallets: readonly T[],
  state: { pendingAdopt: string | null; onboardingSince: number | null; currentAddress: string | null; now: number; windowMs?: number },
): T | null {
  if (state.pendingAdopt) {
    const pending = state.pendingAdopt.toLowerCase()
    return wallets.find((wallet) => wallet.address.toLowerCase() === pending) ?? null
  }
  const since = state.onboardingSince
  if (since === null || state.now - since >= (state.windowMs ?? ONBOARDING_WINDOW_MS)) return null
  const current = state.currentAddress?.toLowerCase() ?? null
  return [...wallets]
    .filter((wallet) => wallet.connectedAt >= since && wallet.address.toLowerCase() !== current)
    .sort((a, b) => b.connectedAt - a.connectedAt)[0] ?? null
}

/** True when this page load is the return leg of a Privy OAuth redirect. */
export function isPrivyOAuthReturn(search: string): boolean {
  const params = new URLSearchParams(search)
  return params.has("privy_oauth_code") || params.has("privy_oauth_state")
}

/** The onboarding start saved before an OAuth redirect, if this load is its
 * return and it is recent enough. Anything else (plain reloads included) never
 * resumes onboarding, so a stale remembered wallet still can't be auto-adopted. */
export function resumedOnboardingSince(stored: string | null, search: string, now: number): number | null {
  if (!stored || !isPrivyOAuthReturn(search)) return null
  const since = Number(stored)
  if (!Number.isFinite(since) || since > now || now - since >= OAUTH_RETURN_WINDOW_MS) return null
  return since
}
