import { base, baseSepolia } from "viem/chains"

export const PRIVY_SESSION_KEY = "bt_privy_active_wallet"
export const PRIVY_DISCONNECTED_KEY = "bt_privy_disconnected"
/** When Connect/login was pressed; survives the Google/social OAuth redirect. */
export const PRIVY_ONBOARDING_KEY = "bt_privy_onboarding"

/** If a new embedded wallet hasn't appeared by then, offer Retry instead of spinning forever. */
export const WALLET_SETUP_TIMEOUT_MS = 15_000

export const PRIVY_APPEARANCE = {
  theme: "#001F3F",
  accentColor: "#e0b23a",
  logo: "https://bushidotoadz.world/bushido-toadz-logo.png",
  landingHeader: "Enter Bushido Toadz",
  loginMessage: "Connect your wallet, or continue with email or Google.",
  showWalletLoginFirst: true,
  walletChainType: "ethereum-only",
  walletList: ["detected_ethereum_wallets", "coinbase_wallet", "base_account", "metamask", "wallet_connect"],
} as const

// Google is enabled in the Privy dashboard (Privy's shared OAuth app). Apple
// stays off: it needs a paid Apple Developer account.
export const PRIVY_LOGIN_METHODS = ["wallet", "email", "google"] as const
export const PRIVY_DEFAULT_CHAIN = base
/**
 * Production builds (live site and previews) are Base mainnet only, so an
 * embedded wallet can never be pointed at a testnet. Local dev keeps Base Sepolia.
 */
export const PRIVY_BASE_ONLY = process.env.NODE_ENV === "production"
export const PRIVY_SUPPORTED_CHAINS = PRIVY_BASE_ONLY ? ([base] as const) : ([base, baseSepolia] as const)
// Global transaction UI is enabled; only the embedded session LOGIN hides it.
export const PRIVY_EMBEDDED_WALLET_UI = true
export const privyTestConfig = {
  appearance: PRIVY_APPEARANCE,
  loginMethods: PRIVY_LOGIN_METHODS,
  embeddedWallets: {
    ethereum: { createOnLogin: "users-without-wallets" },
    showWalletUIs: PRIVY_EMBEDDED_WALLET_UI,
  },
  defaultChain: base,
  supportedChains: PRIVY_SUPPORTED_CHAINS,
} as const

export type PrivyWalletIdentity = {
  address: string
  name: string
  isEmbedded: boolean
}

export function isEmbeddedWallet(walletClientType: string | undefined): boolean {
  return walletClientType === "privy" || walletClientType === "privy-v2" || walletClientType === "embedded"
}

export function rememberActivePrivyWallet(wallet: PrivyWalletIdentity | null): void {
  try {
    if (wallet) localStorage.setItem(PRIVY_SESSION_KEY, JSON.stringify(wallet))
    else localStorage.removeItem(PRIVY_SESSION_KEY)
  } catch {
    // Storage is best-effort; the live React state remains authoritative.
  }
}

export function readActivePrivyWallet(): PrivyWalletIdentity | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PRIVY_SESSION_KEY) || "null")
    if (!value || typeof value !== "object") return null
    const wallet = value as Record<string, unknown>
    if (typeof wallet.address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(wallet.address)) return null
    return {
      address: wallet.address,
      name: typeof wallet.name === "string" ? wallet.name : "Wallet",
      isEmbedded: wallet.isEmbedded === true,
    }
  } catch {
    return null
  }
}

export function markPrivyDisconnected(disconnected: boolean): void {
  try {
    if (disconnected) localStorage.setItem(PRIVY_DISCONNECTED_KEY, "1")
    else localStorage.removeItem(PRIVY_DISCONNECTED_KEY)
  } catch {
    // Storage may be disabled in a webview; live disconnect still works.
  }
}

export function wasPrivyDisconnected(): boolean {
  try {
    return localStorage.getItem(PRIVY_DISCONNECTED_KEY) === "1"
  } catch {
    return false
  }
}

export function markPrivyOnboarding(since: number | null): void {
  try {
    if (since === null) localStorage.removeItem(PRIVY_ONBOARDING_KEY)
    else localStorage.setItem(PRIVY_ONBOARDING_KEY, String(since))
  } catch {
    // Storage blocked: in-page (popup / wallet) logins still adopt normally.
  }
}
export function readPrivyOnboarding(): string | null {
  try {
    return localStorage.getItem(PRIVY_ONBOARDING_KEY)
  } catch {
    return null
  }
}
