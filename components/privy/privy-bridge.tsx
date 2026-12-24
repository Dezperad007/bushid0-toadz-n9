"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import {
  usePrivy, useSignMessage, useWallets, useConnectWallet, useConnectOrCreateWallet,
  useLinkAccount, useLogin, useCreateWallet, useExportWallet, type ConnectedWallet,
} from "@privy-io/react-auth"
import { useSetActiveWallet } from "@privy-io/wagmi"
import { useAccount } from "wagmi"
import { base } from "viem/chains"
import { clearWalletSession } from "@/lib/siwe-core"
import { clearWalletSessionToken } from "@/lib/auth-fetch"
import { markPrivyBridgeActive, setPrivyHostMode } from "@/lib/privy/bridge-status"
import { registerPrivyProvider } from "@/lib/privy/provider"
import { clearLegacyWalletState, clearWagmiConnectionStorage, markUserDisconnected, writeActiveWallet } from "@/lib/wallet-providers"
import {
  isEmbeddedWallet, markPrivyDisconnected, readActivePrivyWallet,
  rememberActivePrivyWallet, wasPrivyDisconnected, markPrivyOnboarding, readPrivyOnboarding,
  WALLET_SETUP_TIMEOUT_MS,
} from "@/lib/privy/config"
import {
  beginPrivyWalletTransition, createPrivyWalletSession, retryPrivyWalletSession,
} from "@/lib/privy/session"
import { chooseAdoptionTarget, choosePrivyWallet, OAUTH_RETURN_WINDOW_MS, privyUserWalletAddress, resumedOnboardingSince, isPrivyOAuthReturn, hasPrivyOAuthReturnFlag, clearPrivyOAuthReturnFlag, rememberPrivyOAuthReturn } from "@/lib/privy/selection"
import { PrivyBridgeContext, type PrivyBridgeValue, type PrivyWalletView } from "@/lib/privy/react-context"
import { PRIVY_INIT_TIMEOUT_MS } from "./privy-entry"

function walletName(wallet: Pick<ConnectedWallet, "meta" | "walletClientType">): string {
  if (isEmbeddedWallet(wallet.walletClientType)) return "Bushido wallet"
  return wallet.meta.name || (wallet.walletClientType === "coinbase_wallet" ? "Coinbase Wallet" : "Wallet")
}

export function PrivyBridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, error: sdkInitError, linkWallet, logout } = usePrivy()
  const { exportWallet } = useExportWallet()
  // The wallet the user actually picks in Privy's modal is the only wallet a
  // Connect/Switch may adopt. Without this, a still-remembered injected wallet
  // was auto-selected the moment "Connect" was pressed after a disconnect.
  const [pendingAdopt, setPendingAdopt] = useState<string | null>(null)
  // Google/social login is a full-page redirect: the in-memory "Connect was
  // pressed" marker is lost, so after a Disconnect the returning login was never
  // adopted (the user landed back "not connected"). Resume it from storage, but
  // only on the actual OAuth return load.
  const [resumedSince] = useState(() => {
    if (typeof window === "undefined") return null
    rememberPrivyOAuthReturn(window.location.search)
    return resumedOnboardingSince(
      readPrivyOnboarding(),
      window.location.search,
      Date.now(),
      isPrivyOAuthReturn(window.location.search) || hasPrivyOAuthReturnFlag(),
    )
  })
  const onboardingSinceRef = useRef<number | null>(resumedSince)
  const connectedRef = useRef(false)
  const onboardingWindowRef = useRef<number | undefined>(resumedSince !== null ? OAUTH_RETURN_WINDOW_MS : undefined)
  const adopt = useCallback((address: unknown) => {
    if (typeof address === "string" && /^0x[0-9a-fA-F]{40}$/.test(address)) setPendingAdopt(address.toLowerCase())
  }, [])
  const cancelOnboardingRef = useRef<() => void>(() => {})
  const { connectWallet } = useConnectWallet({
    onSuccess: ({ wallet }) => adopt(wallet.address),
    onError: () => cancelOnboardingRef.current(),
  })
  const { connectOrCreateWallet } = useConnectOrCreateWallet({
    onSuccess: ({ wallet }) => adopt(wallet.address),
    onError: () => cancelOnboardingRef.current(),
  })
  useLinkAccount({
    onSuccess: ({ linkedAccount }) => { if (linkedAccount.type === "wallet") adopt((linkedAccount as { address?: string }).address) },
    onError: () => cancelOnboardingRef.current(),
  })
  useLogin({
    onComplete: ({ user }) => { if (onboardingSinceRef.current !== null) adopt(privyUserWalletAddress(user)) },
    onError: () => cancelOnboardingRef.current(),
  })
  const { createWallet } = useCreateWallet({ onSuccess: ({ wallet }) => { if (onboardingSinceRef.current !== null) adopt(wallet.address) } })
  const { wallets, ready: walletsReady } = useWallets()
  const { setActiveWallet } = useSetActiveWallet()
  const { address: wagmiAddress } = useAccount()
  const { signMessage } = useSignMessage()
  const signMessageRef = useRef(signMessage)
  signMessageRef.current = signMessage

  const [selectedAddress, setSelectedAddress] = useState<string | null>(null)
  const [establishedAddress, setEstablishedAddress] = useState<string | null>(null)
  const [chainId, setChainId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sessionError, setSessionError] = useState(false)
  const [initTimedOut, setInitTimedOut] = useState(false)
  const [userDisconnected, setUserDisconnected] = useState(wasPrivyDisconnected)
  const selectedRef = useRef<string | null>(null)
  const generationRef = useRef(0)
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())
  const previousAuthRef = useRef<boolean | null>(null)
  const walletsRef = useRef(wallets)
  walletsRef.current = wallets
  const staleAddressesRef = useRef<Set<string>>(new Set())
  const walletsSeenRef = useRef(false)
  const createWalletRef = useRef(createWallet)
  createWalletRef.current = createWallet
  const [walletSetupStuck, setWalletSetupStuck] = useState(false)
  const setupStartedAtRef = useRef<number | null>(null)
  const activeWallet = wallets.find((wallet) => wallet.address.toLowerCase() === selectedAddress?.toLowerCase()) ?? null

  const viewWallets: PrivyWalletView[] = wallets.map((wallet) => ({
    address: wallet.address,
    name: walletName(wallet),
    chainId: Number.parseInt(wallet.chainId.replace(/^eip155:/, ""), 10) || base.id,
    isEmbedded: isEmbeddedWallet(wallet.walletClientType),
  }))
  // Chain updates must not cancel an in-flight session signature.
  const walletsKey = viewWallets.map((wallet) => `${wallet.address}:${wallet.isEmbedded}:${wallet.name}`).join("|")

  const invalidate = useCallback(() => {
    ++generationRef.current
    selectedRef.current = null
    setSelectedAddress(null)
    setEstablishedAddress(null)
    setChainId(null)
    setBusy(false)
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

  const cancelOnboarding = useCallback(() => {
    // Closing or canceling the Privy/Coinbase modal must not leave a half
    // session or a remembered connector that auto-opens on the next Connect.
    setPendingAdopt(null)
    onboardingSinceRef.current = null
    onboardingWindowRef.current = undefined
    markPrivyOnboarding(null)
    clearPrivyOAuthReturnFlag()
    setupStartedAtRef.current = null
    setWalletSetupStuck(false)
    setBusy(false)
    setError(null)
    clearWagmiConnectionStorage()
  }, [])
  cancelOnboardingRef.current = cancelOnboarding

  const synchronize = useCallback(async (
    selected: ConnectedWallet,
    generation: number,
    sessionGeneration: number,
    retrySession: boolean,
  ): Promise<void> => {
    const normalized = selected.address.toLowerCase()
    const current = () => generationRef.current === generation && selectedRef.current === normalized
    if (!current()) return
    if (retrySession) retryPrivyWalletSession(selected.address)
    try {
      await setActiveWallet(selected)
      if (!current()) return
      if (Number.parseInt(selected.chainId.replace(/^eip155:/, ""), 10) !== base.id) {
        await selected.switchChain(base.id)
        if (!current()) return
      }
      const provider = await selected.getEthereumProvider()
      if (!current()) return
      const sign = async (message: string) => {
        if (!current()) throw new Error("Your selected wallet changed. Please retry with your current wallet.")
        const { signature } = await signMessageRef.current(
          { message },
          { address: selected.address, uiOptions: { showWalletUIs: !isEmbeddedWallet(selected.walletClientType) } },
        )
        return signature
      }
      registerPrivyProvider(provider, selected.address, sign)
      writeActiveWallet({ method: "privy", address: selected.address })
      rememberActivePrivyWallet({ address: selected.address, name: walletName(selected), isEmbedded: isEmbeddedWallet(selected.walletClientType) })
      markPrivyDisconnected(false)
      setChainId(base.id)
      setError(null)
      try {
        await createPrivyWalletSession(selected.address, sign, sessionGeneration)
        if (!current()) return
        setEstablishedAddress(selected.address)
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
      if (!current()) return
      setEstablishedAddress(null)
      markPrivyBridgeActive(false)
      setError(cause instanceof Error ? cause.message : "Could not connect this wallet. Please try another.")
    } finally {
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
    // Once the previous session's wallets have actually left the list, they
    // can be forgotten: a later re-login with the same Google account reuses
    // the same address and must be allowed to adopt it.
    if (staleAddressesRef.current.size && ![...staleAddressesRef.current].some((address) => wallets.some((wallet) => wallet.address.toLowerCase() === address))) {
      staleAddressesRef.current = new Set()
    }
    const adoptTarget = chooseAdoptionTarget(wallets, {
      pendingAdopt,
      onboardingSince: onboardingSinceRef.current,
      currentAddress: selectedRef.current,
      now: Date.now(),
      windowMs: onboardingWindowRef.current,
      ignoreAddresses: [...staleAddressesRef.current],
    })
    if (adoptTarget) {
      setPendingAdopt(null)
      onboardingSinceRef.current = null
      onboardingWindowRef.current = undefined
      markPrivyOnboarding(null); clearPrivyOAuthReturnFlag()
      staleAddressesRef.current = new Set()
      setupStartedAtRef.current = null
      setWalletSetupStuck(false)
      if (userDisconnected) {
        setUserDisconnected(false)
        markPrivyDisconnected(false)
        markUserDisconnected(false)
      }
      if (selectedRef.current !== adoptTarget.address.toLowerCase()) beginSelection(adoptTarget, false)
      return
    }
    if (userDisconnected) {
      if (selectedRef.current || selectedAddress) forget()
      return
    }
    if (!wallets.length) {
      // Privy can report walletsReady before the restored wallet appears. Treating
      // that first empty list as a disconnect cleared the SIWE token, so opening
      // /game after signing in on / asked for a second signature.
      if (walletsSeenRef.current && (selectedRef.current || selectedAddress)) forget()
      return
    }
    walletsSeenRef.current = true
    const selected = choosePrivyWallet(wallets, {
      currentAddress: selectedRef.current,
      rememberedAddress: readActivePrivyWallet()?.address,
      wagmiAddress,
      now: Date.now(),
    })
    if (!selected) return
    const normalized = selected.address.toLowerCase()
    // setActiveWallet or a network change can update the collection. It must
    // not restart sign-in or add a redundant signature for the same wallet.
    if (selectedRef.current === normalized) return
    beginSelection(selected, selectedRef.current === null)
  // walletsKey deliberately represents identities, not chain values. wagmi is
  // only a first reconnect fallback, never a user's selection override.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, walletsReady, walletsKey, authenticated, userDisconnected, pendingAdopt, synchronize, enqueue])

  function beginSelection(selected: ConnectedWallet, restoring: boolean) {
    const normalized = selected.address.toLowerCase()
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
  }

  // "wallets": Connect another wallet (wallet list only, for a signed-in user).
  // "login": the main Connect. Always offers wallets + email + Google unless a
  //   wallet is already connected here (then it links another wallet).
  // "fresh": Sign in with email or Google instead (switches account).
  const snapshotStaleWallets = useCallback(() => {
    staleAddressesRef.current = new Set(walletsRef.current.map((wallet) => wallet.address.toLowerCase()))
  }, [])

  const endPrivySession = useCallback(async () => {
    snapshotStaleWallets()
    forget()
    setUserDisconnected(true)
    markPrivyDisconnected(true)
    markUserDisconnected(true)
    setPendingAdopt(null)
    setWalletSetupStuck(false)
    setupStartedAtRef.current = null
    clearLegacyWalletState()
    clearWagmiConnectionStorage()
    await clearWalletSession()
    try {
      await Promise.all(walletsRef.current.filter((wallet) => !isEmbeddedWallet(wallet.walletClientType)).map(async (wallet) => {
        try { wallet.disconnect() } catch { /* connector already gone */ }
      }))
      if (authenticated) await logout()
    } finally {
      await clearWalletSession()
    }
  }, [authenticated, forget, logout, snapshotStaleWallets])

  const retryWalletSetup = useCallback(async () => {
    setError(null)
    setWalletSetupStuck(false)
    setupStartedAtRef.current = Date.now()
    const existing = walletsRef.current.find((wallet) => isEmbeddedWallet(wallet.walletClientType)) ?? walletsRef.current[0]
    if (existing) { adopt(existing.address); return }
    if (selectedRef.current) {
      const selected = walletsRef.current.find((wallet) => wallet.address.toLowerCase() === selectedRef.current)
      if (selected) { adopt(selected.address); return }
    }
    try {
      const wallet = await createWalletRef.current()
      adopt(wallet?.address)
    } catch (cause) {
      const existingAfter = walletsRef.current.find((wallet) => isEmbeddedWallet(wallet.walletClientType)) ?? walletsRef.current[0]
      if (existingAfter) { adopt(existingAfter.address); return }
      setWalletSetupStuck(true)
      setError(cause instanceof Error ? cause.message : "Still setting up your wallet. Please retry.")
    }
  }, [adopt])

  const chooseOnboard = useCallback(async (mode: "wallets" | "login" | "fresh") => {
    setError(null)
    // The disconnected flag is cleared only once a wallet is actually chosen
    // in the modal (see adoption above), so closing the modal, or a stale
    // remembered connector, can never silently reconnect the old wallet.
    setPendingAdopt(null)
    onboardingSinceRef.current = Date.now()
    onboardingWindowRef.current = undefined
    markPrivyOnboarding(onboardingSinceRef.current)
    clearLegacyWalletState()
    if (!connectedRef.current) clearWagmiConnectionStorage()
    // Wallet-only list just for adding a wallet while one is connected here;
    // with nothing connected, every entry point gets the full login.
    if (mode === "wallets" && connectedRef.current) { connectWallet({ walletChainType: "ethereum-only" }); return }
    if (mode !== "fresh" && authenticated && connectedRef.current) { linkWallet({ walletChainType: "ethereum-only" }); return }
    // A Google/email login can leave Privy authenticated with an embedded
    // wallet that this app never adopted (redirect return, delayed wallet
    // creation, or a stale connectedAt). Connect must finish that session,
    // not log the user out of the wallet they just made.
    if (mode !== "fresh" && authenticated && !connectedRef.current) {
      const existing = wallets.find((wallet) => isEmbeddedWallet(wallet.walletClientType)) ?? wallets[0]
      if (existing) { adopt(existing.address); return }
      // Brand-new Google/email: the embedded wallet is still being created.
      // Logging out here used to abort Privy's "Creating your wallet" step.
      if (onboardingSinceRef.current !== null) {
        setupStartedAtRef.current ??= Date.now()
        void retryWalletSetup()
        return
      }
    }
    // "Use email or Google instead", or a leftover session with no wallet to
    // finish: end Privy fully so the next Google account starts clean.
    if (authenticated) {
      await endPrivySession()
      onboardingSinceRef.current = Date.now()
      markPrivyOnboarding(onboardingSinceRef.current)
    }
    connectOrCreateWallet()
  }, [adopt, authenticated, connectWallet, connectOrCreateWallet, endPrivySession, linkWallet, retryWalletSetup, wallets])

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
    snapshotStaleWallets()
    forget()
    setUserDisconnected(true)
    setError(null)
    setBusy(false)
    setWalletSetupStuck(false)
    setupStartedAtRef.current = null
    markPrivyDisconnected(true)
    markUserDisconnected(true)
    clearLegacyWalletState()
    clearWagmiConnectionStorage()
    setPendingAdopt(null)
    onboardingSinceRef.current = null
    onboardingWindowRef.current = undefined
    markPrivyOnboarding(null); clearPrivyOAuthReturnFlag()
    await clearWalletSession()
    try {
      // Forget every external connector (so the next Connect asks the
      // extension for its current account) and end the Privy session.
      await Promise.all(wallets.filter((wallet) => !isEmbeddedWallet(wallet.walletClientType)).map(async (wallet) => {
        try { wallet.disconnect() } catch { /* connector already gone */ }
      }))
      if (authenticated) await logout()
    } finally {
      await clearWalletSession()
    }
  }, [authenticated, logout, wallets, forget, snapshotStaleWallets])

  // Brand-new Google/email accounts: Privy shows an uncloseable "Creating your
  // wallet" screen until create() resolves. If it hangs, or the wallet never
  // appears in useWallets, offer Retry instead of spinning forever.
  const waitingForWallet = Boolean(
    !userDisconnected && authenticated && !establishedAddress && (onboardingSinceRef.current !== null || busy || walletSetupStuck),
  )
  useEffect(() => {
    if (!waitingForWallet) {
      setupStartedAtRef.current = null
      if (walletSetupStuck) setWalletSetupStuck(false)
      return
    }
    setupStartedAtRef.current ??= Date.now()
    const remaining = WALLET_SETUP_TIMEOUT_MS - (Date.now() - setupStartedAtRef.current)
    const timer = setTimeout(() => setWalletSetupStuck(true), Math.max(0, remaining))
    return () => clearTimeout(timer)
  }, [waitingForWallet, walletSetupStuck, walletsKey, pendingAdopt, busy, authenticated, userDisconnected, establishedAddress])

  // Privy can stay unready when its frame is blocked (preview origins, content
  // blockers). After the same timeout the entry card uses, stop reporting a
  // permanent Connecting state so the button can offer a reload.
  useEffect(() => {
    if (ready && walletsReady) {
      setInitTimedOut(false)
      return
    }
    const timer = setTimeout(() => setInitTimedOut(true), PRIVY_INIT_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [ready, walletsReady])
  const isConnected = !userDisconnected && !!activeWallet && !!establishedAddress
    && establishedAddress.toLowerCase() === activeWallet.address.toLowerCase()
  connectedRef.current = isConnected
  const canExportKey = isConnected && !!activeWallet && isEmbeddedWallet(activeWallet.walletClientType)
  const value: PrivyBridgeValue = {
    enabled: true,
    ready: ready && walletsReady,
    address: isConnected ? activeWallet.address : null,
    selectedAddress,
    name: activeWallet ? walletName(activeWallet) : null,
    chainId: activeWallet ? chainId : null,
    isConnected,
    isLoading: ((!ready || !walletsReady) && !initTimedOut) || busy,
    wallets: viewWallets,
    error: ready ? error : null,
    sessionError,
    sdkError: !!sdkInitError || initTimedOut,
    walletSetupPending: waitingForWallet && !walletSetupStuck,
    walletSetupStuck,
    connect: () => { void chooseOnboard("wallets") },
    login: () => { void chooseOnboard("login") },
    loginWithEmailOrSocial: () => { void chooseOnboard("fresh") },
    selectWallet,
    switchToBase,
    disconnect,
    retryWalletSetup: () => { void retryWalletSetup() },
    clearSessionError: () => setSessionError(false),
    canExportKey,
    // Privy renders and controls the whole export flow; the key never reaches this app.
    exportKey: async () => {
      if (canExportKey && activeWallet) await exportWallet({ address: activeWallet.address })
    },
  }
  return <PrivyBridgeContext.Provider value={value}>{children}</PrivyBridgeContext.Provider>
}
