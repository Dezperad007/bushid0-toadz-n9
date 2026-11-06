"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { useConnectWallet, useLinkAccount, usePrivy, useSignMessage, useWallets, type ConnectedWallet } from "@privy-io/react-auth"
import { useSetActiveWallet } from "@privy-io/wagmi"
import { useAccount, useConfig } from "wagmi"
import { base } from "viem/chains"
import { clearWalletSession } from "@/lib/siwe-core"
import { clearWalletSessionToken } from "@/lib/auth-fetch"
import { markPrivyBridgeActive, setPrivyHostMode } from "@/lib/privy/bridge-status"
import { registerPrivyProvider } from "@/lib/privy/provider"
import { clearLegacyWalletState, markUserDisconnected, writeActiveWallet } from "@/lib/wallet-providers"
import {
  isEmbeddedWallet, markPrivyDisconnected, readActivePrivyWallet,
  rememberActivePrivyWallet, wasPrivyDisconnected,
} from "@/lib/privy/config"
import {
  beginPrivyWalletTransition, createPrivyWalletSession, retryPrivyWalletSession,
} from "@/lib/privy/session"
import { choosePrivyWallet } from "@/lib/privy/selection"
import { currentExternalWallet, forgetPrivyWagmiState } from "@/lib/privy/connection-state"
import { PrivyBridgeContext, type PrivyBridgeValue, type PrivyWalletView } from "@/lib/privy/react-context"

function walletName(wallet: Pick<ConnectedWallet, "meta" | "walletClientType">): string {
  if (isEmbeddedWallet(wallet.walletClientType)) return "Bushido wallet"
  return wallet.meta.name || (wallet.walletClientType === "coinbase_wallet" ? "Coinbase Wallet" : "Wallet")
}

export function PrivyBridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, error: sdkInitError, connectOrCreateWallet, connectWallet, linkWallet, logout } = usePrivy()
  const { wallets, ready: walletsReady } = useWallets()
  const { setActiveWallet } = useSetActiveWallet()
  const config = useConfig()
  const { address: wagmiAddress } = useAccount()
  const { signMessage } = useSignMessage()
  const signMessageRef = useRef(signMessage)
  signMessageRef.current = signMessage
  const walletsRef = useRef(wallets)
  walletsRef.current = wallets
  const [preferredAddress, setPreferredAddress] = useState<string | null>(null)
  // A connect/link flow is the user's explicit wallet selection. Without its
  // callback, ordinary restoration can outrank the newly chosen account.
  useConnectWallet({ onSuccess: ({ wallet }) => setPreferredAddress(wallet.address) })
  useLinkAccount({ onSuccess: ({ linkedAccount }) => {
    if (linkedAccount.type === "wallet" && "address" in linkedAccount) setPreferredAddress(linkedAccount.address)
  } })

  const [selectedAddress, setSelectedAddress] = useState<string | null>(null)
  const [resolvedWallet, setResolvedWallet] = useState<ConnectedWallet | null>(null)
  const [establishedAddress, setEstablishedAddress] = useState<string | null>(null)
  const [chainId, setChainId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sessionError, setSessionError] = useState(false)
  const [userDisconnected, setUserDisconnected] = useState(wasPrivyDisconnected)
  const selectedRef = useRef<string | null>(null)
  const generationRef = useRef(0)
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())
  const previousAuthRef = useRef<boolean | null>(null)
  const activeWallet = wallets.find((wallet) => wallet.address.toLowerCase() === selectedAddress?.toLowerCase())
    ?? (resolvedWallet?.address.toLowerCase() === selectedAddress?.toLowerCase() ? resolvedWallet : null)

  const viewWallets: PrivyWalletView[] = wallets.map((wallet) => ({
    address: wallet.address,
    name: walletName(wallet),
    chainId: Number.parseInt(wallet.chainId.replace(/^eip155:/, ""), 10) || base.id,
    isEmbedded: isEmbeddedWallet(wallet.walletClientType),
  }))
  // eth_requestAccounts can be one render ahead of Privy's collection. Keep
  // the verified current account visible instead of displaying the cached one.
  if (activeWallet && !wallets.some((wallet) => wallet.address.toLowerCase() === activeWallet.address.toLowerCase())) {
    viewWallets.push({
      address: activeWallet.address,
      name: walletName(activeWallet),
      chainId: chainId ?? base.id,
      isEmbedded: isEmbeddedWallet(activeWallet.walletClientType),
    })
  }
  // Chain updates must not cancel an in-flight session signature.
  const walletsKey = viewWallets.map((wallet) => `${wallet.address}:${wallet.isEmbedded}:${wallet.name}`).join("|")

  const invalidate = useCallback(() => {
    ++generationRef.current
    selectedRef.current = null
    setSelectedAddress(null)
    setResolvedWallet(null)
    setEstablishedAddress(null)
    setChainId(null)
    registerPrivyProvider(null)
    markPrivyBridgeActive(false)
    writeActiveWallet(null)
  }, [])

  useEffect(() => {
    // A configured Privy provider must never route through an old injected
    // connector during reconnect, between selections, or after disconnect.
    setPrivyHostMode(true)
    clearLegacyWalletState()
    registerPrivyProvider(null)
    markPrivyBridgeActive(false)
    return () => {
      generationRef.current += 1
      setPrivyHostMode(false)
      registerPrivyProvider(null)
      markPrivyBridgeActive(false)
    }
  }, [])

  const forget = useCallback(() => {
    invalidate()
    clearWalletSessionToken()
    rememberActivePrivyWallet(null)
    setSessionError(false)
  }, [invalidate])

  const synchronize = useCallback(async (
    selected: ConnectedWallet,
    generation: number,
    sessionGeneration: number,
    retrySession: boolean,
  ): Promise<void> => {
    let normalized = selected.address.toLowerCase()
    const current = () => generationRef.current === generation && selectedRef.current === normalized
    if (!current()) return
    try {
      let effective = selected
      // Explicit connection, linking and switching read the live extension
      // account. Restoring an existing embedded session stays passive.
      if (retrySession) {
        const resolved = await currentExternalWallet(selected, walletsRef.current)
        if (!current()) return
        effective = resolved.wallet as ConnectedWallet
        if (resolved.addressChanged) {
          normalized = effective.address.toLowerCase()
          selectedRef.current = normalized
          setSelectedAddress(effective.address)
          clearWalletSessionToken()
        }
      }
      if (retrySession) retryPrivyWalletSession(effective.address)
      await setActiveWallet(effective)
      if (!current()) return
      if (Number.parseInt(effective.chainId.replace(/^eip155:/, ""), 10) !== base.id) {
        await effective.switchChain(base.id)
        if (!current()) return
      }
      // Network changes invalidate prior provider instances. Resolve accounts
      // again if necessary and only then create a signer for this same address.
      const provider = await effective.getEthereumProvider()
      if (!isEmbeddedWallet(effective.walletClientType)) {
        const accounts: unknown = await provider.request({ method: "eth_accounts" })
        if (!Array.isArray(accounts) || typeof accounts[0] !== "string" || accounts[0].toLowerCase() !== normalized) {
          throw new Error("Your wallet account changed before sign-in. Please choose it again.")
        }
      }
      if (!current()) return
      setResolvedWallet(effective)
      const sign = async (message: string) => {
        if (!current()) throw new Error("Your selected wallet changed. Please retry with your current wallet.")
        const { signature } = await signMessageRef.current(
          { message },
          { address: effective.address, uiOptions: { showWalletUIs: !isEmbeddedWallet(effective.walletClientType) } },
        )
        return signature
      }
      registerPrivyProvider(provider, effective.address, sign)
      writeActiveWallet({ method: "privy", address: effective.address })
      rememberActivePrivyWallet({ address: effective.address, name: walletName(effective), isEmbedded: isEmbeddedWallet(effective.walletClientType) })
      markPrivyDisconnected(false)
      setChainId(base.id)
      setError(null)
      try {
        await createPrivyWalletSession(effective.address, sign, sessionGeneration)
        if (!current()) return
        setEstablishedAddress(effective.address)
        markPrivyBridgeActive(true)
        setSessionError(false)
      } catch (cause) {
        if (!current()) return
        setEstablishedAddress(null)
        markPrivyBridgeActive(false)
        setSessionError(true)
        const message = cause instanceof Error ? cause.message : "Wallet sign-in did not complete. Please try again."
        if (!/changed|retry|rejected|denied|closed|cancel|unavailable|ready/i.test(message)) setError(message)
      }
    } catch (cause) {
      if (generationRef.current === generation) {
        const message = cause instanceof Error ? cause.message : "Could not connect this wallet. Please try another."
        // This attempt no longer owns the selection. A later explicit retry
        // invalidates it again; do not keep an unauthenticated restore alive.
        if (selectedRef.current === normalized) selectedRef.current = null
        setSessionError(true)
        setResolvedWallet(null)
        setEstablishedAddress(null)
        setBusy(false)
        registerPrivyProvider(null)
        markPrivyBridgeActive(false)
        writeActiveWallet(null)
        setError(message)
      }
    } finally {
      // Settle every non-superseded attempt so a failed selection cannot
      // leave the wallet controls permanently disabled.
      if (generationRef.current === generation) setBusy(false)
    }
  }, [setActiveWallet])

  const enqueue = useCallback((work: () => Promise<void>): Promise<void> => {
    const pending = queueRef.current.then(work, work)
    queueRef.current = pending.catch(() => {})
    return pending
  }, [])

  useEffect(() => {
    if (!ready || !walletsReady) return
    const authChanged = previousAuthRef.current !== null && previousAuthRef.current !== authenticated
    if (authChanged) forget()
    previousAuthRef.current = authenticated
    if (userDisconnected) {
      if (selectedRef.current || selectedAddress) forget()
      return
    }
    if (!wallets.length) {
      if (selectedRef.current || selectedAddress || readActivePrivyWallet()) forget()
      return
    }
    const explicit = preferredAddress
      ? wallets.find((wallet) => wallet.address.toLowerCase() === preferredAddress.toLowerCase())
      : undefined
    // An auth refresh is not a wallet choice. Wait for useConnectWallet/
    // useLinkAccount callbacks rather than auto-selecting one of its wallets.
    if (preferredAddress && !explicit) return
    const selected = explicit ?? choosePrivyWallet(wallets, {
      currentAddress: selectedRef.current,
      rememberedAddress: readActivePrivyWallet()?.address,
      wagmiAddress,
      now: Date.now(),
    })
    if (!selected) return
    if (preferredAddress) setPreferredAddress(null)
    const normalized = selected.address.toLowerCase()
    // setActiveWallet or a network change can update the collection. It must
    // not restart sign-in or add a redundant signature for the same wallet.
    if (selectedRef.current === normalized && !explicit) return
    // SDK wallet-list refreshes must not cancel a signature already underway.
    if (busy) return
    const restoring = !explicit && selectedRef.current === null
    ++generationRef.current
    const generation = generationRef.current
    const sessionGeneration = beginPrivyWalletTransition()
    selectedRef.current = null
    setEstablishedAddress(null)
    registerPrivyProvider(null)
    markPrivyBridgeActive(false)
    writeActiveWallet(null)
    // Restored sessions are checked for this exact address before signing.
    // Only a newly selected identity invalidates the old session up front.
    if (!restoring) clearWalletSessionToken()
    selectedRef.current = normalized
    setSelectedAddress(selected.address)
    setChainId(Number.parseInt(selected.chainId.replace(/^eip155:/, ""), 10) || base.id)
    setBusy(true)
    setError(null)
    setSessionError(false)
    void enqueue(() => synchronize(selected, generation, sessionGeneration, !restoring))
  // walletsKey deliberately represents identities, not chain values. wagmi is
  // only a first reconnect fallback, never a user's selection override.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, walletsReady, walletsKey, authenticated, userDisconnected, preferredAddress, synchronize, enqueue])

  const chooseOnboard = useCallback((walletsOnly: boolean) => {
    setError(null)
    setUserDisconnected(false)
    markPrivyDisconnected(false)
    markUserDisconnected(false)
    clearLegacyWalletState()
    if (authenticated) {
      // The picker must not call connectOrCreateWallet while authenticated:
      // Privy rejects that call without opening a modal.
      if (walletsOnly) connectWallet({ walletChainType: "ethereum-only" })
      else linkWallet({ walletChainType: "ethereum-only" })
    } else {
      connectOrCreateWallet()
    }
  }, [authenticated, connectWallet, connectOrCreateWallet, linkWallet])

  const selectWallet = useCallback(async (address: string) => {
    const selected = wallets.find((wallet) => wallet.address.toLowerCase() === address.toLowerCase())
    if (!selected) throw new Error("That wallet is no longer connected. Please connect it again.")
    invalidate()
    clearWalletSessionToken()
    ++generationRef.current
    const generation = generationRef.current
    const sessionGeneration = beginPrivyWalletTransition()
    selectedRef.current = selected.address.toLowerCase()
    setSelectedAddress(selected.address)
    setChainId(Number.parseInt(selected.chainId.replace(/^eip155:/, ""), 10) || base.id)
    setBusy(true)
    setError(null)
    setSessionError(false)
    setUserDisconnected(false)
    markPrivyDisconnected(false)
    markUserDisconnected(false)
    clearLegacyWalletState()
    // Serialized verification means a slow previous response cannot overwrite
    // the next wallet's cookie, even in a restrictive mobile webview.
    await enqueue(() => synchronize(selected, generation, sessionGeneration, true))
    if (generationRef.current !== generation) throw new Error("Your wallet selection changed. Please choose it again.")
  }, [wallets, synchronize, invalidate, enqueue])

  const switchToBase = useCallback(async () => {
    if (!activeWallet || !selectedRef.current) return false
    const generation = generationRef.current
    const normalized = selectedRef.current
    try {
      await activeWallet.switchChain(base.id)
      if (generation !== generationRef.current || normalized !== selectedRef.current) return false
      setChainId(base.id)
      return true
    } catch { return false }
  }, [activeWallet])

  const disconnect = useCallback(async () => {
    // Invalidate every pending signer before any local or SDK cleanup.
    beginPrivyWalletTransition()
    forget()
    setPreferredAddress(null)
    setUserDisconnected(true)
    setError(null)
    setBusy(false)
    markPrivyDisconnected(true)
    markUserDisconnected(true)
    // Serialize with the previous wallet transition so its final cleanup cannot
    // race the next explicit login and overwrite the new wallet cookie.
    await enqueue(async () => {
      await clearWalletSession()
      try {
        await forgetPrivyWagmiState(config)
        if (authenticated) await logout()
        await Promise.all(wallets.map(async (wallet) => { await wallet.disconnect() }))
      } finally {
        // Logout/reconnect hooks may recreate hints. Clear once more afterwards.
        try { await forgetPrivyWagmiState(config) } catch { /* local app state is already inert */ }
        forget()
        rememberActivePrivyWallet(null)
        await clearWalletSession()
      }
    })
  }, [authenticated, logout, wallets, forget, enqueue, config])

  const isConnected = !userDisconnected && !!activeWallet && !!establishedAddress
    && establishedAddress.toLowerCase() === activeWallet.address.toLowerCase()
  const value: PrivyBridgeValue = {
    enabled: true,
    ready: ready && walletsReady,
    address: isConnected ? activeWallet.address : null,
    selectedAddress,
    name: activeWallet ? walletName(activeWallet) : null,
    chainId: activeWallet ? chainId : null,
    isConnected,
    isLoading: !ready || !walletsReady || busy,
    wallets: viewWallets,
    error: ready ? error : null,
    sessionError,
    sdkError: !!sdkInitError,
    connect: () => chooseOnboard(true),
    login: () => chooseOnboard(false),
    selectWallet,
    switchToBase,
    disconnect,
    clearSessionError: () => setSessionError(false),
  }
  return <PrivyBridgeContext.Provider value={value}>{children}</PrivyBridgeContext.Provider>
}
