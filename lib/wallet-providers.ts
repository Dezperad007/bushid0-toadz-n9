"use client"

/**
 * One place that knows how to reach every wallet the app supports:
 *
 *  - farcaster : the Farcaster mini-app SDK provider (Warpcast / Farcaster clients)
 *  - coinbase  : Coinbase Wallet — the Base App injected provider when inside Base App,
 *                otherwise the Coinbase Wallet SDK (Smart Wallet popup, no extension needed)
 *  - injected  : any EIP-6963 browser wallet (MetaMask, Rabby, Coinbase extension, ...)
 *
 * The hook (`useWallet`) picks a method; signing code (`lib/wallet-tx.ts`) asks this
 * module for the *active* provider so trades are always signed by the wallet the user
 * actually connected — never by whichever extension happens to own `window.ethereum`.
 */

import { isPrivyHostMode } from "@/lib/privy/bridge-status"

export type WalletMethod = "farcaster" | "coinbase" | "injected" | "walletconnect" | "privy"

export type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] | object }) => Promise<any>
  on?: (event: string, handler: (...args: any[]) => void) => void
  removeListener?: (event: string, handler: (...args: any[]) => void) => void
  disconnect?: () => Promise<void>
  isCoinbaseWallet?: boolean
  isMetaMask?: boolean
}

export type WalletOption = {
  method: WalletMethod
  /** EIP-6963 reverse-DNS id for injected wallets, e.g. "io.metamask". */
  rdns?: string
  name: string
  icon?: string
  /** True when the wallet is present right now (extension installed / inside its app). */
  ready: boolean
}

type MiniAppSdk = { wallet?: { getEthereumProvider?: () => Promise<any> } } | null | undefined

type Eip6963Detail = {
  info: { uuid: string; name: string; icon: string; rdns: string }
  provider: Eip1193Provider
}

export const ACTIVE_WALLET_KEY = "toby_wallet_active"
export const LEGACY_WALLET_KEY = "toby_wallet_state"
const DISCONNECTED_KEY = "toby_wallet_disconnected"

// ---------------------------------------------------------------------------
// EIP-6963 discovery
// ---------------------------------------------------------------------------

const discovered = new Map<string, Eip6963Detail>()
let discoveryStarted = false

function startDiscovery() {
  if (discoveryStarted || typeof window === "undefined") return
  discoveryStarted = true
  window.addEventListener("eip6963:announceProvider", (event: any) => {
    const detail = event?.detail as Eip6963Detail | undefined
    if (detail?.info?.rdns && detail.provider) discovered.set(detail.info.rdns, detail)
  })
  window.dispatchEvent(new Event("eip6963:requestProvider"))
}

/** Every injected wallet we can see, deduplicated by rdns. */
export function listInjectedWallets(): WalletOption[] {
  startDiscovery()
  const out: WalletOption[] = []
  for (const d of discovered.values()) {
    out.push({ method: "injected", rdns: d.info.rdns, name: d.info.name, icon: d.info.icon, ready: true })
  }
  // Legacy single-provider wallets that never announce via 6963.
  const legacy = (window as any).ethereum as Eip1193Provider | undefined
  if (legacy && out.length === 0) {
    out.push({
      method: "injected",
      rdns: legacy.isCoinbaseWallet ? "com.coinbase.wallet" : legacy.isMetaMask ? "io.metamask" : "legacy",
      name: legacy.isCoinbaseWallet ? "Coinbase Wallet" : legacy.isMetaMask ? "MetaMask" : "Browser wallet",
      ready: true,
    })
  }
  return out
}

/** Which discovered wallet owns this provider object (so a no-rdns connect is remembered precisely). */
export function rdnsForProvider(provider: Eip1193Provider | null): string | undefined {
  if (!provider) return undefined
  for (const d of discovered.values()) if (d.provider === provider) return d.info.rdns
  return undefined
}

function getInjectedProvider(rdns?: string): Eip1193Provider | null {
  startDiscovery()
  if (rdns && discovered.has(rdns)) return discovered.get(rdns)!.provider
  const first = discovered.values().next().value as Eip6963Detail | undefined
  return first?.provider ?? ((window as any).ethereum as Eip1193Provider | undefined) ?? null
}

// ---------------------------------------------------------------------------
// Environment detection
// ---------------------------------------------------------------------------

export function isInsideBaseApp(): boolean {
  if (typeof window === "undefined") return false
  const eth = (window as any).ethereum
  const ua = navigator.userAgent
  // `isCoinbaseWallet` alone is NOT enough: the Coinbase Wallet desktop extension sets it
  // too. Only the in-app browser sets `isCoinbaseBrowser` / a Coinbase user agent.
  return !!(eth?.isCoinbaseBrowser || /CoinbaseWallet|Base App/i.test(ua))
}

/**
 * The Coinbase/Base wallet is the page's host: inside Base App / Coinbase Wallet's in-app
 * browser. On mobile there are no extensions, so an injected `isCoinbaseWallet` provider is
 * always the in-app browser even if its user agent doesn't say so.
 */
export function coinbaseIsHost(): boolean {
  if (typeof window === "undefined") return false
  return isInsideBaseApp() || (isMobileBrowser() && !!(window as any).ethereum?.isCoinbaseWallet)
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false
  return /android|iphone|ipad|ipod/i.test(navigator.userAgent)
}

// ---------------------------------------------------------------------------
// Coinbase Wallet SDK (Smart Wallet popup for plain web browsers)
// ---------------------------------------------------------------------------

let coinbaseSdkProvider: Eip1193Provider | null = null

async function getCoinbaseSdkProvider(): Promise<Eip1193Provider> {
  if (coinbaseSdkProvider) return coinbaseSdkProvider
  const { createCoinbaseWalletSDK } = await import("@coinbase/wallet-sdk")
  const sdk = createCoinbaseWalletSDK({
    appName: "Bushido Toadz",
    appLogoUrl: `${window.location.origin}/icon.png`,
    appChainIds: [8453],
    // "all" lets the popup offer both Smart Wallet and the Coinbase Wallet extension/app.
    preference: { options: "all" },
  })
  coinbaseSdkProvider = sdk.getProvider() as unknown as Eip1193Provider
  return coinbaseSdkProvider
}

// ---------------------------------------------------------------------------
// WalletConnect v2 (any mobile/desktop wallet via QR or deep link). The project ID is
// public by design; without it the option is simply hidden.
// ---------------------------------------------------------------------------

const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? ""
let wcProviderPromise: Promise<any> | null = null
const WC_SESSION_HINT = "toby_wc_session"

export function walletConnectAvailable(): boolean {
  return !!WC_PROJECT_ID
}

/** True if a WalletConnect session was established before (so init is worth it on load). */
export function hasWalletConnectSessionHint(): boolean {
  try {
    return typeof window !== "undefined" && localStorage.getItem(WC_SESSION_HINT) === "1"
  } catch {
    return false
  }
}

function setWcHint(on: boolean) {
  try {
    if (on) localStorage.setItem(WC_SESSION_HINT, "1")
    else localStorage.removeItem(WC_SESSION_HINT)
  } catch {}
}

export async function getWalletConnectProvider(): Promise<Eip1193Provider | null> {
  if (typeof window === "undefined" || !WC_PROJECT_ID) return null
  if (!wcProviderPromise) {
    wcProviderPromise = (async () => {
      const { EthereumProvider } = await import("@walletconnect/ethereum-provider")
      const origin = window.location.origin
      const provider = await EthereumProvider.init({
        projectId: WC_PROJECT_ID,
        chains: [8453], // Base only
        showQrModal: true, // desktop: QR; mobile: wallet list with deep links
        rpcMap: { 8453: "https://mainnet.base.org" },
        methods: ["eth_sendTransaction", "personal_sign", "eth_signTypedData_v4", "wallet_switchEthereumChain"],
        metadata: {
          name: "Bushido Toadz",
          description: "Bushido Toadz on Base",
          url: "https://bushidotoadz.world",
          icons: [`${origin}/icon.png`],
          redirect: { universal: "https://bushidotoadz.world" },
        },
        qrModalOptions: { themeMode: "dark", themeVariables: { "--wcm-accent-color": "#e0b23a", "--w3m-accent": "#e0b23a" } } as any,
      })
      provider.on?.("disconnect", () => setWcHint(false))
      return provider
    })().catch((e) => {
      wcProviderPromise = null
      throw e
    })
  }
  return wcProviderPromise
}

/** Open the WalletConnect modal (QR / wallet list) and return the approved accounts. */
export async function connectWalletConnect(provider: any, fresh: boolean): Promise<string[]> {
  if (fresh && provider.session) await provider.disconnect().catch(() => {})
  if (!provider.session) await provider.connect()
  setWcHint(true)
  return uniqueAddresses([provider.accounts, await provider.request({ method: "eth_accounts" }).catch(() => [])])
}

export function isWalletConnectProvider(p: any): boolean {
  return !!p && typeof p.connect === "function" && !!p.signer && "session" in p
}

/** True for the Coinbase SDK popup provider (its own session; no permission RPCs). */
export function isCoinbaseSdkProvider(p: Eip1193Provider | null): boolean {
  return !!p && p === coinbaseSdkProvider
}

/**
 * Load the Coinbase SDK ahead of the click (picker opened), so the popup opens within the
 * user gesture. A dynamic import inside the click handler makes Safari block the popup.
 */
export function preloadCoinbaseSdk() {
  if (typeof window === "undefined" || coinbaseIsHost()) return
  void getCoinbaseSdkProvider().catch(() => {})
}

/**
 * Coinbase Wallet: the Base App / Coinbase Wallet in-app browser provider when we're inside
 * it, the Coinbase SDK popup (Smart Wallet or Coinbase Wallet app) everywhere else.
 *
 * The desktop Coinbase Wallet *extension* also sets `window.ethereum.isCoinbaseWallet`, but
 * it is listed as its own injected option. Routing the "Coinbase Wallet" option to the
 * extension is what made switching dead-end on desktop/PWA: the extension treats
 * `wallet_requestPermissions` as a no-op and only ever exposes one account.
 */
async function getCoinbaseProvider(): Promise<Eip1193Provider | null> {
  if (typeof window === "undefined") return null
  const eth = (window as any).ethereum as Eip1193Provider | undefined
  if (coinbaseIsHost() && eth) return eth
  return getCoinbaseSdkProvider()
}

// ---------------------------------------------------------------------------
// Resolve + remember the active provider
// ---------------------------------------------------------------------------

export type ActiveWallet = { method: WalletMethod; rdns?: string; address?: string }

export function readActiveWallet(): ActiveWallet | null {
  try {
    const raw = localStorage.getItem(ACTIVE_WALLET_KEY)
    const active = raw ? (JSON.parse(raw) as ActiveWallet) : null
    // A "privy" marker only means something while the Privy tree is mounted.
    // On the legacy rail (mini apps, Coinbase Wallet's in-app browser) a marker
    // left by an earlier Privy session must not block the real wallet.
    if (active?.method === "privy" && !isPrivyHostMode()) return null
    return active
  } catch {
    return null
  }
}

export function writeActiveWallet(active: ActiveWallet | null) {
  try {
    if (active) localStorage.setItem(ACTIVE_WALLET_KEY, JSON.stringify(active))
    else localStorage.removeItem(ACTIVE_WALLET_KEY)
  } catch {
    /* storage unavailable */
  }
}

/** Same-tab listeners (every wallet hook instance) refresh the disconnect flag. */
export const WALLET_DISCONNECT_FLAG_EVENT = "toby-wallet-disconnect-flag"

/** The user tapped Disconnect; suppress silent auto-reconnect until they connect again. */
export function markUserDisconnected(flag: boolean) {
  try {
    if (flag) localStorage.setItem(DISCONNECTED_KEY, "1")
    else localStorage.removeItem(DISCONNECTED_KEY)
  } catch {
    /* storage unavailable */
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(WALLET_DISCONNECT_FLAG_EVENT))
}

export function wasUserDisconnected(): boolean {
  try {
    return localStorage.getItem(DISCONNECTED_KEY) === "1"
  } catch {
    return false
  }
}

export async function resolveProvider(
  method: WalletMethod,
  sdk: MiniAppSdk,
  rdns?: string,
): Promise<Eip1193Provider | null> {
  if (typeof window === "undefined") return null
  switch (method) {
    case "farcaster": {
      if (!sdk?.wallet?.getEthereumProvider) return null
      try {
        const p = await sdk.wallet.getEthereumProvider()
        return p && typeof p.request === "function" ? p : null
      } catch {
        return null
      }
    }
    case "coinbase":
      return getCoinbaseProvider()
    case "injected":
      return getInjectedProvider(rdns)
    case "walletconnect":
      return getWalletConnectProvider().catch(() => null)
    case "privy": {
      const { getPrivyProvider } = await import("@/lib/privy/provider")
      return getPrivyProvider()
    }
  }
}

/**
 * Provider for whatever wallet the user last connected. Falls back to the Farcaster SDK
 * provider inside Farcaster and to any injected wallet on the web, so legacy sessions keep
 * working before the user reconnects through the new picker.
 */
export async function getActiveProvider(sdk: MiniAppSdk): Promise<Eip1193Provider | null> {
  if (typeof window === "undefined") return null
  // Privy supplies the provider for its explicitly selected embedded/external
  // wallet. Never substitute window.ethereum or a previously used connector.
  const { getPrivyAddress, getPrivyProvider } = await import("@/lib/privy/provider")
  // Export a real transition guard rather than a stale SSR marker; the module
  // is evaluated on demand in the browser only. Never choose window.ethereum
  // between Privy selections, even when the connection effect is unmounted.
  if (getPrivyAddress()) return getPrivyProvider()
  if (isPrivyHostMode()) return null
  const active = readActiveWallet()
  if (active) {
    const p = await resolveProvider(active.method, sdk, active.rdns)
    if (p) return p
  }
  // Inside the Coinbase Wallet / Base in-app browser the injected provider is the real
  // wallet. The Farcaster SDK still exposes getEthereumProvider() there, but outside a
  // mini-app host its requests are posted to a parent frame that never answers, so a
  // personal_sign through it hangs forever (points silently never sent).
  const eth = (window as any).ethereum as Eip1193Provider | undefined
  if (coinbaseIsHost() && eth?.request) return eth
  const inFrame = (() => {
    try {
      return window.parent !== window
    } catch {
      return true
    }
  })()
  const isRN = !!(window as any).ReactNativeWebView
  if (inFrame || isRN) {
    const fc = await resolveProvider("farcaster", sdk)
    if (fc) return fc
  }
  return getInjectedProvider()
}

/** Which wallets can the user pick from right now, in the order we'd recommend them. */
export function listWalletOptions(sdk: MiniAppSdk, isFarcasterEnv: boolean): WalletOption[] {
  if (typeof window === "undefined") return []
  const opts: WalletOption[] = []

  if (isFarcasterEnv && sdk?.wallet?.getEthereumProvider) {
    opts.push({ method: "farcaster", name: "Farcaster wallet", ready: true })
  }

  const insideBaseApp = isInsideBaseApp()
  const cbHost = coinbaseIsHost()
  opts.push({
    method: "coinbase",
    name: insideBaseApp ? "Base App wallet" : "Coinbase Smart Wallet",
    ready: true, // SDK popup means Coinbase Wallet is always reachable on the web
  })

  if (walletConnectAvailable() && !cbHost) {
    opts.push({ method: "walletconnect", name: "WalletConnect", ready: true })
  }

  for (const inj of listInjectedWallets()) {
    // Inside the Coinbase/Base in-app browser the injected provider IS the coinbase option.
    if (cbHost && inj.rdns === "com.coinbase.wallet") continue
    opts.push(inj.rdns === "com.coinbase.wallet" ? { ...inj, name: "Coinbase Wallet extension" } : inj)
  }

  return opts
}

const uniqueAddresses = (lists: unknown[]): string[] => {
  const seen = new Set<string>()
  const out: string[] = []
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const a of list) {
      if (typeof a !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(a)) continue
      const key = a.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(a)
    }
  }
  return out
}

/**
 * Every account the wallet is willing to expose to this site, with the wallet's own
 * picker shown where the wallet supports one.
 *
 * Wallets always put *their* active account first in `eth_requestAccounts`, and several
 * (Coinbase Wallet, Base App, Farcaster) treat `wallet_requestPermissions` as a no-op, so
 * "ask the wallet to switch" cannot work reliably. Instead we collect all permitted
 * accounts and let the app choose which one to use.
 */
export async function requestAccountsWithPicker(provider: Eip1193Provider): Promise<string[]> {
  // The Coinbase SDK remembers its session and hands back the same account without any
  // UI, so the only way to offer a different account is to drop the session first.
  if (provider === coinbaseSdkProvider) {
    if (typeof provider.disconnect === "function") await provider.disconnect().catch(() => {})
    return uniqueAddresses([await provider.request({ method: "eth_requestAccounts" })])
  }

  let permitted: unknown = null
  try {
    const perms = await provider.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] })
    const ethAccounts = Array.isArray(perms) ? perms.find((p: any) => p?.parentCapability === "eth_accounts") : null
    permitted = ethAccounts?.caveats?.find((c: any) => c?.type === "restrictReturnedAccounts")?.value ?? null
  } catch (err: any) {
    // 4001 = user closed the picker; anything else means the method isn't supported.
    if (err?.code === 4001) throw err
  }

  const requested = await provider.request({ method: "eth_requestAccounts" })
  const current = await provider.request({ method: "eth_accounts" }).catch(() => [])
  return uniqueAddresses([requested, permitted, current])
}

/** Why this wallet can't offer another account from inside the app, if it can't. */
export function switchLimitation(method: WalletMethod, walletName: string | null): string {
  if (method === "farcaster") {
    return "Your Farcaster client provides this wallet, so it only exposes one account. Change wallets in your Farcaster client's settings, then reopen the app."
  }
  if (coinbaseIsHost()) {
    return "Base App provides this wallet. Switch accounts in Base App and the app will follow."
  }
  const name = walletName ?? "Your wallet"
  return `${name} only exposes its active account. Switch accounts inside ${name} (the app follows automatically), choose "Pick a different account", or use another wallet.`
}

/** Can the app offer a different account / wallet from here, or does the host own the wallet? */
export function hostControlsWallet(method: WalletMethod | null | undefined): boolean {
  return method === "farcaster" || (method === "coinbase" && coinbaseIsHost())
}

/** Wagmi and Coinbase SDK keys that would otherwise auto-reopen the last connector. */
export const WAGMI_CONNECTOR_STORAGE_PATTERN = /^(wagmi\.|wc@|WCM_|WALLETCONNECT_|-walletlink:|CBWSDK|cbwsdk\.?|coinbaseWallet)/i

export function clearWagmiConnectionStorage(): void {
  if (typeof window === "undefined") return
  const wipe = (storage: Storage) => {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key && WAGMI_CONNECTOR_STORAGE_PATTERN.test(key)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
  }
  try { wipe(window.localStorage) } catch { /* storage may be blocked */ }
  try { wipe(window.sessionStorage) } catch { /* storage may be blocked */ }
}

/** Best-effort: tell the wallet we're done so it won't auto-approve `eth_accounts` next time. */
export function clearLegacyWalletState() {
  try {
    localStorage.removeItem(LEGACY_WALLET_KEY)
    window.dispatchEvent(new Event("toby-wallet-sync"))
  } catch {
    // Best-effort only; live Privy state is independent of legacy storage.
  }
}

export async function revokeProvider(provider: Eip1193Provider | null) {
  if (!provider) return
  if (typeof provider.disconnect === "function") {
    await provider.disconnect().catch(() => {})
  }
  // The SDK has no permission RPCs; calling one after disconnect can open its popup.
  if (provider === coinbaseSdkProvider || isWalletConnectProvider(provider)) {
    if (isWalletConnectProvider(provider)) setWcHint(false)
    return
  }
  try {
    await provider.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] })
  } catch {
    /* most wallets don't support revoke; local state is cleared regardless */
  }
}
