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

