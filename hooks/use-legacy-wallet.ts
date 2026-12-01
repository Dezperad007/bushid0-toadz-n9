"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import {
  type Eip1193Provider,
  type WalletMethod,
  type WalletOption,
  getActiveProvider,
  listWalletOptions,
  markUserDisconnected,
  isCoinbaseSdkProvider,
  connectWalletConnect,
  hasWalletConnectSessionHint,
  rdnsForProvider,
  readActiveWallet,
  requestAccountsWithPicker,
  resolveProvider,
  revokeProvider,
  switchLimitation,
  wasUserDisconnected,
  WALLET_DISCONNECT_FLAG_EVENT,
  writeActiveWallet,
} from "@/lib/wallet-providers"
import { clearWalletSession } from "@/lib/siwe-message"
import { walletFetch } from "@/lib/auth-fetch"

type SDK = any

export type WalletType = WalletMethod

export interface WalletState {
  address: string | null
  isConnected: boolean
  isLoading: boolean
  chainId: number | null
  walletType: WalletType | null
  /** Human label for the connected wallet, e.g. "MetaMask" or "Base App wallet". */
  walletName: string | null
  preferredWallet: "coinbase" | "farcaster"
  baseAppProfile: any | null
  isHydrated: boolean
}

export type ConnectOptions = {
  method?: WalletMethod
  rdns?: string
  /** Force the wallet's account picker even if an account is already authorized. */
  picker?: boolean
  /** Revoke the wallet's current grant first so it shows its own account chooser. */
  fresh?: boolean
  /** Use this specific account (must be one the wallet has exposed to the site). */
  address?: string
}

/**
 * Thrown when a wallet exposes more than one account during a switch: the UI should let
 * the user pick one and call `connectWallet` again with `address` set.
 */
export class AccountChoiceRequired extends Error {
  constructor(
    public readonly accounts: string[],
    public readonly method: WalletMethod,
    public readonly rdns: string | undefined,
    public readonly walletName: string,
  ) {
    super("Choose an account")
    this.name = "AccountChoiceRequired"
  }
}

const WALLET_STORAGE_KEY = "toby_wallet_state"
// Fired whenever any useWallet instance persists or clears the wallet so every other
// instance on the page (e.g. the layout-level agent) picks up the change immediately.
const WALLET_SYNC_EVENT = "toby-wallet-sync"
const BASE_CHAIN_ID = 8453

type StoredWallet = Pick<WalletState, "address" | "chainId" | "walletType" | "walletName">

const readStoredWallet = (): StoredWallet | null => {
  try {
    const stored = localStorage.getItem(WALLET_STORAGE_KEY)
    if (!stored) return null
    const parsed = JSON.parse(stored)
    if (!parsed?.address) return null
    return {
      address: parsed.address,
      chainId: parsed.chainId || null,
      walletType: parsed.walletType || null,
      walletName: parsed.walletName || null,
    }
  } catch {
    return null
  }
}

const DEFAULT_STATE: WalletState = {
  address: null,
  isConnected: false,
  isLoading: false,
  chainId: null,
  walletType: null,
  walletName: null,
  preferredWallet: "coinbase",
  baseAppProfile: null,
  isHydrated: false,
}

const parseChainId = (raw: unknown): number =>
  typeof raw === "string" ? Number.parseInt(raw, 16) : Number(raw)

async function switchProviderToBase(provider: Eip1193Provider): Promise<boolean> {
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x2105" }] })
    return true
  } catch (switchError: any) {
    if (switchError?.code !== 4902) return false
    try {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: "0x2105",
            chainName: "Base",
            nativeCurrency: { name: "Ethereum", symbol: "ETH", decimals: 18 },
            rpcUrls: ["https://mainnet.base.org"],
            blockExplorerUrls: ["https://basescan.org"],
          },
        ],
      })
      return true
    } catch {
      return false
    }
  }
}

export function useLegacyWallet(sdk: SDK | null, isFarcasterEnv = false, enabled = true) {
  const [state, setState] = useState<WalletState>(DEFAULT_STATE)
  const [isHydrated, setIsHydrated] = useState(false)
  const [walletOptions, setWalletOptions] = useState<WalletOption[]>([])
  // Lets connectWith compare against the live address without re-creating the callback.
  const stateRef = useRef(state)
  stateRef.current = state

  // Restore persisted wallet state on mount (client-side only to avoid hydration issues)
  useEffect(() => {
    if (!enabled || isHydrated) return
    setIsHydrated(true)
    const stored = readStoredWallet()
    setState((prev) => (stored ? { ...prev, ...stored, isConnected: true, isHydrated: true } : { ...prev, isHydrated: true }))
  }, [enabled, isHydrated])

  // Discover which wallets are reachable. EIP-6963 announcements arrive asynchronously,
  // so re-list shortly after mount.
  useEffect(() => {
    if (!enabled || !isHydrated) return
    const refresh = () => setWalletOptions(listWalletOptions(sdk, isFarcasterEnv))
    refresh()
    const t = setTimeout(refresh, 600)
    window.addEventListener("eip6963:announceProvider", refresh)
    return () => {
      clearTimeout(t)
      window.removeEventListener("eip6963:announceProvider", refresh)
    }
  }, [enabled, sdk, isFarcasterEnv, isHydrated])

  // Keep every useWallet instance in lockstep: when another instance (or another tab)
  // saves or clears the wallet, mirror it here.
  useEffect(() => {
    const syncFromStorage = () => {
      if (!enabled) return
      const stored = readStoredWallet()
      setState((prev) => {
        if (stored) {
          if (prev.address === stored.address && prev.isConnected) return prev
          return { ...prev, ...stored, isConnected: true, isHydrated: true }
        }
        if (!prev.isConnected) return prev
        return { ...prev, address: null, isConnected: false, chainId: null, walletType: null, walletName: null }
      })
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === WALLET_STORAGE_KEY) syncFromStorage()
    }
    window.addEventListener(WALLET_SYNC_EVENT, syncFromStorage)
    window.addEventListener("storage", onStorage)
    return () => {
      window.removeEventListener(WALLET_SYNC_EVENT, syncFromStorage)
      window.removeEventListener("storage", onStorage)
    }
  }, [enabled])

  const switchToBase = useCallback(async (): Promise<boolean> => {
    if (!enabled) return false
    const provider = await getActiveProvider(sdk)
    if (!provider) return false
    const ok = await switchProviderToBase(provider)
    if (ok) setState((prev) => ({ ...prev, chainId: BASE_CHAIN_ID }))
    return ok
  }, [sdk, enabled])

  // Silent auto-connect: re-attach to the wallet the user last used without prompting.
  useEffect(() => {
    if (!enabled || !isHydrated) return
    if (wasUserDisconnected()) return // they tapped Disconnect; wait for an explicit connect
    let mounted = true

    const autoConnect = async () => {
      const active = readActiveWallet()
      const candidates: Array<{ method: WalletMethod; rdns?: string }> = []
      if (active) candidates.push(active)
      // Before the Coinbase SDK/extension split, "coinbase" meant the desktop extension.
      if (active?.method === "coinbase") candidates.push({ method: "injected", rdns: "com.coinbase.wallet" })
      if (isFarcasterEnv) candidates.push({ method: "farcaster" })
      // Only guess "any extension" when we have no record of which wallet was used, so a
      // returning user never silently lands on a different extension's account.
      if (!active) candidates.push({ method: "injected" })

      for (const c of candidates) {
        // Never open the Coinbase SDK popup on page load.
        if (c.method === "coinbase" && !(window as any).ethereum?.isCoinbaseWallet) {
          const stored = readStoredWallet()
          if (stored) continue
        }
        // Only spin up WalletConnect on load when a session exists to restore.
        if (c.method === "walletconnect" && !hasWalletConnectSessionHint()) continue
        const provider = await resolveProvider(c.method, sdk, c.rdns)
        if (!provider) continue
        try {
          // eth_accounts never prompts; it returns [] when we aren't authorized.
          const accounts: string[] = await provider.request({ method: "eth_accounts" })
          if (!accounts?.length || !mounted) continue
          const chainId = parseChainId(await provider.request({ method: "eth_chainId" }))
          const option = listWalletOptions(sdk, isFarcasterEnv).find(
            (o) => o.method === c.method && (!(c.rdns ?? rdnsForProvider(provider)) || o.rdns === (c.rdns ?? rdnsForProvider(provider))),
          )
          const remembered = c.method === "injected" && !c.rdns ? { ...c, rdns: rdnsForProvider(provider) } : c
          setState((prev) => ({
            ...prev,
            address: accounts[0],
            isConnected: true,
            chainId,
            walletType: c.method,
            walletName:
              (c.method === "walletconnect" && (provider as any).session?.peer?.metadata?.name
                ? `${(provider as any).session.peer.metadata.name} (WalletConnect)`
                : option?.name) ?? prev.walletName,
            isHydrated: true,
          }))
          writeActiveWallet(remembered)
          if (chainId !== BASE_CHAIN_ID) await switchProviderToBase(provider)
          return
        } catch {
          /* try next candidate */
        }
      }

      // Nothing verified. Keep any stored address (a plain browser tab may simply have no
      // extension) — real disconnects come from the Disconnect button or accountsChanged.
    }

    const timer = setTimeout(autoConnect, state.address ? 100 : 300)
    return () => {
      mounted = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, sdk, isFarcasterEnv, isHydrated])

  // The 7-day sign-in session belongs to one address. When the active address changes (switch,
  // in-wallet account change, disconnect) drop a session that belongs to the previous one so
  // the agent/claims can never act as the old wallet. The new wallet signs once, lazily, the
  // first time a signed action needs it (agent chat, claim), not on every switch.
  const prevAddressRef = useRef<string | null>(null)
  useEffect(() => {
    if (!enabled || !state.isHydrated) return
    const prev = prevAddressRef.current
    const next = state.isConnected ? state.address?.toLowerCase() ?? null : null
    prevAddressRef.current = next
    if (prev === next) return
    if (!next) {
      if (prev) void clearWalletSession() // disconnected
      return
    }
    // Covers switches AND a page load where the wallet changed while the app was closed:
    // only a session that belongs to a different address is dropped (never a re-sign loop).
    void (async () => {
      try {
        const res = await walletFetch("/api/auth/siwe/session")
        const s = await res.json()
        if (s?.authenticated && String(s.wallet).toLowerCase() !== next) await clearWalletSession()
      } catch {
        /* offline: the server still binds every action to the session's own address */
      }
    })()
  }, [enabled, state.address, state.isConnected, state.isHydrated])

  // Persist wallet state to localStorage and notify sibling instances.
  // Wait for hydration so a freshly-mounted instance's empty default state
  // can't wipe a wallet another instance already saved.
  useEffect(() => {
    if (typeof window === "undefined" || !enabled || !state.isHydrated) return
    const existing = readStoredWallet()
    if (state.address && state.isConnected) {
      if (
        existing?.address === state.address &&
        existing.chainId === state.chainId &&
        existing.walletType === state.walletType &&
        existing.walletName === state.walletName
      )
        return
      localStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({
          address: state.address,
          chainId: state.chainId,
          walletType: state.walletType,
          walletName: state.walletName,
        }),
      )
      window.dispatchEvent(new Event(WALLET_SYNC_EVENT))
    } else if (!state.isConnected && existing) {
      // Privy disabled-mode wrapper calls its own disconnect, never this one.
      window.dispatchEvent(new Event(WALLET_SYNC_EVENT))
    }
  }, [enabled, state.address, state.isConnected, state.chainId, state.walletType, state.walletName, state.isHydrated])

  // Follow the connected wallet: account switches inside the wallet UI and chain changes.
  useEffect(() => {
    if (!enabled || !state.isConnected || !state.walletType) return
    let cleanup: (() => void) | undefined
    let cancelled = false

    ;(async () => {
      // Extensions announce themselves via EIP-6963 asynchronously; if we look before the
      // wallet has answered we'd never subscribe, so poll briefly until it shows up.
      let provider: Awaited<ReturnType<typeof getActiveProvider>> = null
      for (let attempt = 0; attempt < 20 && !cancelled; attempt++) {
        provider = await getActiveProvider(sdk)
        if (provider) break
        await new Promise((r) => setTimeout(r, 500))
      }
      if (!provider || cancelled || typeof provider.on !== "function") return

      const handleChainChanged = (raw: unknown) => {
        const chainId = parseChainId(raw)
        setState((prev) => ({ ...prev, chainId }))
        if (chainId !== BASE_CHAIN_ID) setTimeout(() => switchProviderToBase(provider), 1000)
      }
      const handleAccountsChanged = (accounts: string[]) => {
        if (!accounts?.length) {
          writeActiveWallet(null)
          setState((prev) => ({ ...prev, address: null, isConnected: false, chainId: null, walletType: null, walletName: null }))
        } else {
          // Wallets put their active account first, so a switch inside the extension
          // (Coinbase Wallet, MetaMask, Rabby) is reflected here immediately.
          setState((prev) => ({ ...prev, address: accounts[0], isConnected: true }))
        }
      }
      const handleDisconnect = () => handleAccountsChanged([])

      provider.on("chainChanged", handleChainChanged)
      provider.on("accountsChanged", handleAccountsChanged)
      provider.on("disconnect", handleDisconnect)
      cleanup = () => {
        provider.removeListener?.("chainChanged", handleChainChanged)
        provider.removeListener?.("accountsChanged", handleAccountsChanged)
        provider.removeListener?.("disconnect", handleDisconnect)
      }
    })()

    return () => {
      cancelled = true
      cleanup?.()
    }
    // walletName distinguishes two injected wallets (MetaMask -> Rabby) so the old
    // provider's listeners are dropped when the user switches between them.
  }, [enabled, sdk, state.isConnected, state.walletType, state.walletName])

  const connectWith = useCallback(
    async (method: WalletMethod, rdns: string | undefined, picker: boolean, chosen?: string, fresh = false) => {
      if (!enabled) throw new Error("This wallet flow is disabled on the Privy path.")
      const provider = await resolveProvider(method, sdk, rdns)
      if (!provider) throw new Error("That wallet isn't available here.")
      // "Pick a different account": drop the wallet's grant first so it shows its own
      // account chooser instead of silently handing back the same account.
      // (The SDK path already drops its session inside requestAccountsWithPicker.)
      if (fresh && method !== "walletconnect" && !isCoinbaseSdkProvider(provider)) await revokeProvider(provider)

      const option = listWalletOptions(sdk, isFarcasterEnv).find(
        (o) => o.method === method && (!rdns || o.rdns === rdns),
      )
      let walletName =
        option?.name ?? (method === "farcaster" ? "Farcaster wallet" : method === "coinbase" ? "Coinbase Wallet" : method === "walletconnect" ? "WalletConnect" : "Browser wallet")

      let accounts: string[]
      if (method === "walletconnect" && !chosen) {
        // The wallet app itself shows its account/wallet choice; always start a fresh pairing
        // when the user asks for another wallet so they can pick any wallet and account.
        accounts = await connectWalletConnect(provider, fresh || picker)
        const peer = (provider as any).session?.peer?.metadata?.name
        if (peer) walletName = `${peer} (WalletConnect)`
        picker = false
      } else if (chosen) {
        // The user already picked from the list we showed; just confirm it's still exposed.
        accounts = await provider.request({ method: "eth_accounts" }).catch(() => [])
        if (!accounts.some((a) => a.toLowerCase() === chosen.toLowerCase())) {
          accounts = await provider.request({ method: "eth_requestAccounts" })
        }
      } else if (picker) {
        accounts = await requestAccountsWithPicker(provider)
      } else {
        accounts = await provider.request({ method: "eth_requestAccounts" })
      }
      if (!accounts?.length) throw new Error("No account was authorized.")

      let address: string
      if (chosen) {
        address = accounts.find((a) => a.toLowerCase() === chosen.toLowerCase()) ?? ""
        if (!address) throw new Error(`${walletName} no longer exposes that account. Switch to it inside ${walletName} and try again.`)
      } else if (picker) {
        const currentAddress = stateRef.current.address?.toLowerCase() ?? null
        const sameWallet =
          stateRef.current.walletType === method && (readActiveWallet()?.rdns ?? "") === (rdns ?? "")
        if (accounts.length > 1) throw new AccountChoiceRequired(accounts, method, rdns, walletName)
        // Same account again: nothing to switch, just keep the current connection (no error text).
        void sameWallet
        void currentAddress
        address = accounts[0]
      } else {
        address = accounts[0]
      }

      let chainId = parseChainId(await provider.request({ method: "eth_chainId" }))
      if (chainId !== BASE_CHAIN_ID && (await switchProviderToBase(provider))) chainId = BASE_CHAIN_ID

      markUserDisconnected(false)
      writeActiveWallet({ method, rdns: rdns ?? (method === "injected" ? rdnsForProvider(provider) : undefined) })
      setState((prev) => ({
        ...prev,
        address,
        isConnected: true,
        chainId,
        walletType: method,
        walletName,
        isLoading: false,
        isHydrated: true,
      }))
      return { address, chainId, walletType: method, walletName }
    },
    [sdk, isFarcasterEnv, enabled],
  )

  /**
   * Connect a wallet. With no `method`, picks the natural wallet for the environment
   * (Farcaster SDK inside Farcaster, Base App inside Base App, first injected wallet on
   * the web) — pass a `method` from `walletOptions` to let the user choose.
   */
  const connectWallet = useCallback(
    async (options: ConnectOptions = {}) => {
      setState((prev) => ({ ...prev, isLoading: true }))
      try {
        if (options.method) return await connectWith(options.method, options.rdns, !!options.picker, options.address, !!options.fresh)

        const order: WalletMethod[] = isFarcasterEnv ? ["farcaster", "injected", "coinbase"] : ["injected", "farcaster", "coinbase"]
        let lastError: unknown = null
        for (const method of order) {
          // On a plain mobile browser with no injected wallet, the Coinbase SDK popup
          // (Smart Wallet / Coinbase Wallet app hand-off) connects right here — no
          // forced redirect into Base App.
          try {
            return await connectWith(method, undefined, !!options.picker)
          } catch (err: any) {
            if (err?.code === 4001) throw new Error("Connection request was rejected.")
            lastError = err
          }
        }
        throw lastError instanceof Error ? lastError : new Error("No wallet available. Install Coinbase Wallet or MetaMask.")
      } catch (error) {
        setState((prev) => ({ ...prev, isLoading: false }))
        throw error instanceof Error ? error : new Error("Failed to connect wallet. Please try again.")
      }
    },
    [connectWith, isFarcasterEnv],
  )

  /** Forget the current wallet and stop silent reconnects until the user connects again. */
  const disconnectWallet = useCallback(async () => {
    if (!enabled) return
    const provider = await getActiveProvider(sdk).catch(() => null)
    markUserDisconnected(true)
    writeActiveWallet(null)
    localStorage.removeItem(WALLET_STORAGE_KEY)
    window.dispatchEvent(new Event(WALLET_SYNC_EVENT))
    setState({ ...DEFAULT_STATE, isHydrated: true })
    await Promise.all([revokeProvider(provider), clearWalletSession()])
  }, [sdk, enabled])

  /**
   * Switch account or wallet. With a `method`, connects that wallet (showing its picker);
   * without one, re-opens the picker of the current wallet so the user can choose another
   * account. Falls back to plain connect when the wallet has no picker.
   */
  const switchWallet = useCallback(
    async (options: ConnectOptions = {}) => {
      const method = options.method ?? state.walletType ?? undefined
      const rdns = options.rdns ?? (method === state.walletType ? readActiveWallet()?.rdns : undefined)
      return connectWallet({ method, rdns, picker: true })
    },
    [connectWallet, state.walletType],
  )

  const [userDisconnected, setUserDisconnected] = useState(false)
  useEffect(() => {
    if (!isHydrated) return
    const sync = () => setUserDisconnected(wasUserDisconnected())
    sync()
    window.addEventListener(WALLET_SYNC_EVENT, sync)
    window.addEventListener(WALLET_DISCONNECT_FLAG_EVENT, sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener(WALLET_SYNC_EVENT, sync)
      window.removeEventListener(WALLET_DISCONNECT_FLAG_EVENT, sync)
      window.removeEventListener("storage", sync)
    }
  }, [isHydrated])

  return {
    ...state,
    walletOptions,
    userDisconnected,
    connectWallet,
    disconnectWallet,
    switchWallet,
    switchToBase,
  }
}
