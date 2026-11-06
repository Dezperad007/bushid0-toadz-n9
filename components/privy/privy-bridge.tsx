"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { usePrivy, useSignMessage, useWallets, type ConnectedWallet } from "@privy-io/react-auth"
import { useSetActiveWallet } from "@privy-io/wagmi"
import { useAccount } from "wagmi"
import { base } from "viem/chains"
import { clearWalletSession } from "@/lib/siwe-message"
import { markPrivyBridgeActive, hasActivePrivyBridge } from "@/lib/privy/bridge-status"
import { registerPrivyProvider } from "@/lib/privy/provider"
import {
  clearLegacyWalletState,
  markUserDisconnected,
  writeActiveWallet,
} from "@/lib/wallet-providers"
import {
  isEmbeddedWallet,
  markPrivyDisconnected,
  readActivePrivyWallet,
  rememberActivePrivyWallet,
  wasPrivyDisconnected,
} from "@/lib/privy/config"
import { createPrivyWalletSession, retryPrivyWalletSession } from "@/lib/privy/session"
import { PrivyBridgeContext, type PrivyBridgeValue, type PrivyWalletView } from "@/lib/privy/react-context"

function walletName(wallet: ConnectedWallet): string {
  if (isEmbeddedWallet(wallet.walletClientType)) return "Bushido wallet"
  return wallet.meta.name || (wallet.walletClientType === "coinbase_wallet" ? "Coinbase Wallet" : "Wallet")
}

export function PrivyBridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, error: sdkInitError, connectOrCreateWallet, connectWallet, linkWallet, logout } = usePrivy()
  const { wallets, ready: walletsReady } = useWallets()
  const { setActiveWallet } = useSetActiveWallet()
  const { address: wagmiAddress } = useAccount()
  const { signMessage } = useSignMessage()
  const signMessageRef = useRef(signMessage)
  signMessageRef.current = signMessage

  const [activeAddress, setActiveAddress] = useState<string | null>(null)
  const [chainId, setChainId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sessionError, setSessionError] = useState(false)
  const [userDisconnected, setUserDisconnected] = useState(wasPrivyDisconnected)
  const selectedRef = useRef<string | null>(null)
  const generationRef = useRef(0)
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())
  const previousAuthRef = useRef(false)
  const sessionRequestedRef = useRef<string | null>(null)

  const viewWallets: PrivyWalletView[] = wallets.map((wallet) => ({
    address: wallet.address,
    name: walletName(wallet),
    chainId: Number.parseInt(wallet.chainId.replace(/^eip155:/, ""), 16) || base.id,
    isEmbedded: isEmbeddedWallet(wallet.walletClientType),
  }))
  const walletsKey = viewWallets.map((wallet) => `${wallet.address}:${wallet.chainId}:${wallet.isEmbedded}:${wallet.name}`).join("|")
  const activeWallet = wallets.find((wallet) => wallet.address.toLowerCase() === activeAddress?.toLowerCase())
  useEffect(() => () => markPrivyBridgeActive(false), [])

  const activeView = activeWallet
    ? { address: activeWallet.address, name: walletName(activeWallet), isEmbedded: isEmbeddedWallet(activeWallet.walletClientType) }
    : null

  const synchronize = useCallback(async (wallet: ConnectedWallet): Promise<PrivyWalletView> => {
    const sign = async (message: string) => {
      const { signature } = await signMessageRef.current(
        { message },
        { address: wallet.address, uiOptions: { showWalletUIs: !isEmbeddedWallet(wallet.walletClientType) } },
      )
      return signature
    }
    await setActiveWallet(wallet)
    if (Number.parseInt(wallet.chainId.replace(/^eip155:/, ""), 16) !== base.id) await wallet.switchChain(base.id)
    const provider = await wallet.getEthereumProvider()
    registerPrivyProvider(provider, wallet.address, sign)
    writeActiveWallet({ method: "privy" })
    return {
      address: wallet.address,
      name: walletName(wallet),
      chainId: base.id,
      isEmbedded: isEmbeddedWallet(wallet.walletClientType),
    }
  }, [setActiveWallet])

  useEffect(() => {
    if (!ready || !walletsReady) return
    const generation = ++generationRef.current
    if (previousAuthRef.current && !authenticated) {
      rememberActivePrivyWallet(null)
      registerPrivyProvider(null)
      selectedRef.current = null
      sessionRequestedRef.current = null
      setActiveAddress(null)
      setChainId(null)
    }
    previousAuthRef.current = authenticated
    if (userDisconnected) {
      rememberActivePrivyWallet(null)
      registerPrivyProvider(null)
      selectedRef.current = null
      setActiveAddress(null)
      setChainId(null)
      return
    }
    if (!wallets.length) {
      rememberActivePrivyWallet(null)
      registerPrivyProvider(null)
      selectedRef.current = null
      setActiveAddress(null)
      setChainId(null)
      return
    }

    const remembered = readActivePrivyWallet()
    const newest = [...wallets].sort((a, b) => b.connectedAt - a.connectedAt)[0]
    const justConnected = newest && newest.connectedAt > Date.now() - 30_000
    const selectedAddress = justConnected
      ? newest.address
      : remembered?.address ?? wagmiAddress ?? wallets.find((wallet) => !isEmbeddedWallet(wallet.walletClientType))?.address ?? wallets[0].address
    const selected = wallets.find((wallet) => wallet.address.toLowerCase() === selectedAddress.toLowerCase()) ?? wallets[0]
    const normalized = selected.address.toLowerCase()
    selectedRef.current = normalized
    setActiveAddress(selected.address)
    setChainId(Number.parseInt(selected.chainId.replace(/^eip155:/, ""), 16) || base.id)

    queueRef.current = queueRef.current.then(async () => {
      try {
        const view = await synchronize(selected)
        if (generationRef.current !== generation || selectedRef.current !== normalized) return
        rememberActivePrivyWallet(view)
        markPrivyBridgeActive(true)
        markPrivyDisconnected(false)
        setChainId(view.chainId)
        setError(null)
        if (sessionRequestedRef.current === normalized) return
        sessionRequestedRef.current = normalized
        try {
          await createPrivyWalletSession(selected.address, async (message) => {
            const { signature } = await signMessageRef.current(
              { message },
              { address: selected.address, uiOptions: { showWalletUIs: !isEmbeddedWallet(selected.walletClientType) } },
            )
            return signature
          })
          if (generationRef.current === generation && selectedRef.current === normalized) setSessionError(false)
        } catch {
          if (generationRef.current === generation && selectedRef.current === normalized) setSessionError(true)
        }
      } catch (cause) {
        if (generationRef.current === generation) {
          setError(cause instanceof Error ? cause.message : "Could not connect this wallet. Please try another.")
        }
      }
    })
  // walletsKey deliberately represents the live wallet collection; wagmiAddress
  // is only a first reconnect fallback, never an override for a user's selection.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, walletsReady, walletsKey, authenticated, userDisconnected, synchronize])

  const chooseOnboard = useCallback((walletsOnly: boolean) => {
    setError(null)
    setUserDisconnected(false)
    markPrivyDisconnected(false)
    markUserDisconnected(false)
    clearLegacyWalletState()
    if (authenticated) {
      if (walletsOnly) connectWallet({ walletChainType: "ethereum-only" })
      else linkWallet({ walletChainType: "ethereum-only" })
    } else {
      // External wallets connect without a second Privy-SIWE signature.
      // Social/email users create their embedded wallet on first login, and the
      // existing Bushido wallet-session signature below is the only sign-in.
      connectOrCreateWallet()
    }
  }, [authenticated, connectWallet, connectOrCreateWallet, linkWallet])

  const selectWallet = useCallback(async (address: string) => {
    const selected = wallets.find((wallet) => wallet.address.toLowerCase() === address.toLowerCase())
    if (!selected) throw new Error("That wallet is no longer connected. Please connect it again.")
    const generation = ++generationRef.current
    const normalized = selected.address.toLowerCase()
    setUserDisconnected(false)
    markPrivyDisconnected(false)
    markUserDisconnected(false)
    clearLegacyWalletState()
    selectedRef.current = normalized
    setActiveAddress(selected.address)
    setBusy(true)
    setError(null)
    setSessionError(false)
    // Immediately invalidate the old account/session while selection is in flight.
    registerPrivyProvider(null)
    markPrivyBridgeActive(false)
    writeActiveWallet(null)
    await clearWalletSession().catch(() => {})
    retryPrivyWalletSession(selected.address)

    const work = async () => {
      try {
        const view = await synchronize(selected)
        if (generationRef.current !== generation || selectedRef.current !== normalized) return
        rememberActivePrivyWallet(view)
        markPrivyBridgeActive(true)
        setChainId(view.chainId)
        sessionRequestedRef.current = normalized
        await createPrivyWalletSession(selected.address, async (message) => {
          const { signature } = await signMessageRef.current(
            { message },
            { address: selected.address, uiOptions: { showWalletUIs: !isEmbeddedWallet(selected.walletClientType) } },
          )
          return signature
        })
        if (generationRef.current === generation && selectedRef.current === normalized) setSessionError(false)
      } catch (cause) {
        if (generationRef.current === generation) setError(cause instanceof Error ? cause.message : "Could not switch wallets.")
        throw cause
      } finally {
        if (generationRef.current === generation) setBusy(false)
      }
    }
    const pending = queueRef.current.then(work)
    queueRef.current = pending.catch(() => {})
    await pending
  }, [wallets, synchronize])

  const switchToBase = useCallback(async () => {
    const wallet = wallets.find((item) => item.address.toLowerCase() === activeAddress?.toLowerCase())
    if (!wallet) return false
    try {
      await setActiveWallet(wallet)
      await wallet.switchChain(base.id)
      const provider = await wallet.getEthereumProvider()
      const sign = async (message: string) => {
        const { signature } = await signMessageRef.current({ message }, { address: wallet.address, uiOptions: { showWalletUIs: !isEmbeddedWallet(wallet.walletClientType) } })
        return signature
      }
      registerPrivyProvider(provider, wallet.address, sign)
      setChainId(base.id)
      return true
    } catch {
      return false
    }
  }, [wallets, activeAddress, setActiveWallet])

  const disconnect = useCallback(async () => {
    ++generationRef.current
    setUserDisconnected(true)
    markPrivyDisconnected(true)
    markUserDisconnected(true)
    rememberActivePrivyWallet(null)
    registerPrivyProvider(null)
    markPrivyBridgeActive(false)
    clearLegacyWalletState()
    sessionRequestedRef.current = null
    selectedRef.current = null
    setSessionError(false)
    setActiveAddress(null)
    setChainId(null)
    setError(null)
    try {
      if (authenticated) await logout()
      else await Promise.all(wallets.map(async (wallet) => { await wallet.disconnect() }))
    } finally {
      await clearWalletSession()
    }
  }, [authenticated, logout, wallets])

  const chooseOnboardCallback = useCallback(() => chooseOnboard(true), [chooseOnboard])
  const chooseLoginCallback = useCallback(() => chooseOnboard(false), [chooseOnboard])
  const value: PrivyBridgeValue = {
    enabled: true,
    ready: ready && walletsReady,
    address: userDisconnected || !activeWallet || !hasActivePrivyBridge() ? null : activeWallet.address,
    name: activeView?.name ?? null,
    chainId: activeView ? chainId : null,
    isConnected: !userDisconnected && !!activeView && hasActivePrivyBridge(),
    isLoading: !ready || !walletsReady || busy,
    wallets: viewWallets,
    error: ready ? error : null,
    sessionError,
    sdkError: !!sdkInitError,
    connect: chooseOnboardCallback,
    login: chooseLoginCallback,
    selectWallet,
    switchToBase,
    disconnect,
    clearSessionError: () => setSessionError(false),
  }
  return <PrivyBridgeContext.Provider value={value}>{children}</PrivyBridgeContext.Provider>
}
