export type PrivySelection = {
  address: string
  connectedAt: number
  embedded?: boolean
  isEmbedded?: boolean
  walletClientType?: string
}

export function isEmbeddedSelection(wallet: Pick<PrivySelection, "embedded" | "isEmbedded" | "walletClientType">): boolean {
  return wallet.embedded === true || wallet.isEmbedded === true || (wallet.walletClientType ?? "").startsWith("privy") || wallet.walletClientType === "embedded"
}

/** Address of the embedded (or first) wallet on a Privy user, if any. */
export function privyUserWalletAddress(user: {
  wallet?: { address?: string } | null
  linkedAccounts?: ReadonlyArray<{ type?: string; address?: string; walletClientType?: string; connectorType?: string }>
} | null | undefined): string | undefined {
  if (user?.wallet?.address) return user.wallet.address
  const accounts = user?.linkedAccounts ?? []
  const wallets = accounts.filter((account) => account.type === "wallet" && typeof account.address === "string")
  const embedded = wallets.find((account) => isEmbeddedSelection({ walletClientType: account.walletClientType ?? account.connectorType }))
  return (embedded ?? wallets[0])?.address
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
  if (identity.currentAddress) {
    const current = find(identity.currentAddress)
    if (current) return current
    // accountsChanged: the selected address left the connector. Follow the
    // replacement instead of staying stuck on a wallet that is no longer there.
    if (newest.connectedAt > identity.now - 30_000) return newest
    return find(identity.rememberedAddress) ?? find(identity.wagmiAddress) ?? newest
  }
  const remembered = find(identity.rememberedAddress)
  // Only a genuinely new wallet outranks the remembered selection. A connector
  // can refresh the existing wallet's connectedAt field during restoration; that
  // must not switch accounts or issue a fresh signature on every reload.
  if (newest.connectedAt > identity.now - 30_000 && newest.address.toLowerCase() !== remembered?.address.toLowerCase()) return newest
  if (remembered) return remembered
  if (newest.connectedAt > identity.now - 30_000) return newest
  return remembered ?? find(identity.wagmiAddress) ?? wallets.find((wallet) => !isEmbeddedSelection(wallet)) ?? wallets[0]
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
  state: {
    pendingAdopt: string | null
    onboardingSince: number | null
    currentAddress: string | null
    now: number
    windowMs?: number
    /** Addresses left over from the previous Privy session (Google A → B). Never auto-adopted. */
    ignoreAddresses?: readonly string[]
  },
): T | null {
  const ignored = new Set((state.ignoreAddresses ?? []).map((address) => address.toLowerCase()))
  const usable = wallets.filter((wallet) => !ignored.has(wallet.address.toLowerCase()))
  if (state.pendingAdopt) {
    const pending = state.pendingAdopt.toLowerCase()
    // A success callback may name a leftover wallet from the session we just ended.
    if (ignored.has(pending)) return null
    return usable.find((wallet) => wallet.address.toLowerCase() === pending) ?? null
  }
  const since = state.onboardingSince
  if (since === null || state.now - since >= (state.windowMs ?? ONBOARDING_WINDOW_MS)) return null
  const current = state.currentAddress?.toLowerCase() ?? null
  const fresh = [...usable]
    .filter((wallet) => wallet.connectedAt >= since && wallet.address.toLowerCase() !== current)
    .sort((a, b) => b.connectedAt - a.connectedAt)[0] ?? null
  if (fresh) return fresh
  // Re-login with the same Google/email account reuses the existing embedded
  // wallet, whose connectedAt is often the original creation time (too old to
  // look "fresh"). Adopt that wallet, never a stale injected one, and never a
  // leftover from the account we just signed out of.
  return usable.find((wallet) => isEmbeddedSelection(wallet) && wallet.address.toLowerCase() !== current) ?? null
}

/** True when this page load is the return leg of a Privy OAuth redirect. */
export function isPrivyOAuthReturn(search: string): boolean {
  const params = new URLSearchParams(search)
  return params.has("privy_oauth_code") || params.has("privy_oauth_state")
}

/** Survives Privy stripping ?privy_oauth_* from the URL, and the brief
 * legacy-tree probe that runs before Privy mounts on this app. */
export const PRIVY_OAUTH_RETURN_FLAG = "bt_privy_oauth_return"

export function rememberPrivyOAuthReturn(search: string): boolean {
  if (!isPrivyOAuthReturn(search)) return false
  try { sessionStorage.setItem(PRIVY_OAUTH_RETURN_FLAG, "1") } catch { /* storage may be blocked */ }
  return true
}

export function hasPrivyOAuthReturnFlag(): boolean {
  try { return sessionStorage.getItem(PRIVY_OAUTH_RETURN_FLAG) === "1" } catch { return false }
}

export function clearPrivyOAuthReturnFlag(): void {
  try { sessionStorage.removeItem(PRIVY_OAUTH_RETURN_FLAG) } catch { /* ignore */ }
}

/** The onboarding start saved before an OAuth redirect, if this load is its
 * return and it is recent enough. Anything else (plain reloads included) never
 * resumes onboarding, so a stale remembered wallet still can't be auto-adopted.
 * `oauthReturn` lets the caller pass a session flag after Privy strips the URL. */
export function resumedOnboardingSince(stored: string | null, search: string, now: number, oauthReturn = isPrivyOAuthReturn(search)): number | null {
  if (!stored || !oauthReturn) return null
  const since = Number(stored)
  if (!Number.isFinite(since) || since > now || now - since >= OAUTH_RETURN_WINDOW_MS) return null
  return since
}
