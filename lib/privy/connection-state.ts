import { type Config } from "wagmi"
import { disconnect as disconnectWagmiConnector } from "wagmi/actions"
import { clearLegacyWalletState } from "@/lib/wallet-providers"

/** The account first exposed by eth_requestAccounts is the extension's current one. */
export type AccountProvider = {
  request: (args: { method: "eth_requestAccounts" }) => Promise<unknown>
  isEmbedded?: boolean
}

export async function requestCurrentExternalAccount(provider: AccountProvider): Promise<string> {
  const accounts = await provider.request({ method: "eth_requestAccounts" })
  if (!Array.isArray(accounts)) throw new Error("This wallet did not provide an account. Please try again.")
  if (typeof accounts[0] !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(accounts[0])) {
    throw new Error("No current wallet account is authorized. Please choose one in your wallet.")
  }
  return accounts[0]
}

export function privyWagmiStorageKeys(connectorIds: readonly string[]): string[] {
  return ["recentConnectorId", ...connectorIds.map((id) => `${id}.disconnected`)]
}

/**
 * Privy WagmiProvider deliberately disables reconnectOnMount, but its connector
 * can still be reactivated by a persisted wagmi session during an explicit connect.
 * Drop every connection and its per-connector history, not only local app flags.
 */
export async function forgetPrivyWagmiState(config: Config): Promise<void> {
  const connectors = new Set(Array.from(config.state.connections.values(), (connection) => connection.connector))
  await Promise.all(Array.from(connectors, async (connector) => {
    try { await disconnectWagmiConnector(config, { connector }) } catch { /* local logout must still finish */ }
  }))
  config.setState((state) => ({
    ...state,
    connections: new Map(),
    current: null,
    status: "disconnected",
  }))
  const storage = config.storage
  if (storage) {
    for (const key of privyWagmiStorageKeys(config.connectors.map((connector) => connector.id))) {
      try { await storage.removeItem(key) } catch { /* localStorage remains a fallback */ }
    }
  }
  // Also remove the same wagmi keys directly: nonstandard storage adapters in
  // mobile webviews may clear asynchronously, and legacy injected state is separate.
  try {
    localStorage.removeItem("wagmi.recentConnectorId")
    for (const connector of config.connectors) localStorage.removeItem(`${connector.id}.disconnected`)
  } catch { /* storage may be unavailable */ }
  clearLegacyWalletState()
}

export type ExternalWalletAccount = {
  address: string
  getEthereumProvider: () => Promise<AccountProvider>
}

/** Resolve the live extension account without silently signing as the cached one. */
export async function currentExternalWallet<T extends ExternalWalletAccount>(
  selected: T,
  candidates: readonly T[],
): Promise<{ wallet: T; provider: AccountProvider; addressChanged: boolean }> {
  let wallet = selected
  let provider = await wallet.getEthereumProvider()
  // Some adapters publish a fresh account only when connection is explicitly
  // requested. Never fall back to a cached eth_accounts or wagmi address here.
  const address = await requestCurrentExternalAccount(provider)
  const announced = candidates.find((candidate) => candidate.address.toLowerCase() === address.toLowerCase())
  if (wallet.address.toLowerCase() === address.toLowerCase()) {
    return { wallet, provider, addressChanged: false }
  }
  // Privy exposes other permitted accounts of the same extension. Use that
  // complete wallet object when present, including its Privy login/link state.
  // Otherwise retain the adapter, replacing only the now-current address; wagmi
  // will bind it to this extension's connector id and read that live account.
  wallet = announced ?? { ...selected, address }
  provider = await wallet.getEthereumProvider()
  const confirmed = await requestCurrentExternalAccount(provider)
  if (wallet.address.toLowerCase() !== confirmed.toLowerCase()) {
    throw new Error("Your wallet account changed while connecting. Please choose it again.")
  }
  return { wallet, provider, addressChanged: true }
}
