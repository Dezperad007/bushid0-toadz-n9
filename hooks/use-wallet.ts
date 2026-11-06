"use client"

import { useCallback, useContext } from "react"
import { useLegacyWallet, type ConnectOptions, type WalletState, type WalletType } from "./use-legacy-wallet"
import { useOptionalPrivyBridge } from "@/components/privy/use-privy-bridge"
import { wasPrivyDisconnected } from "@/lib/privy/config"
import { PrivyRoutingModeContext } from "@/lib/privy/routing-mode"

export { AccountChoiceRequired } from "./use-legacy-wallet"
export type { ConnectOptions, WalletState, WalletType }

export type WalletConnection = { address: string; chainId: number | null; walletType: WalletType; walletName: string | null }
export type WalletApi = WalletState & {
  walletOptions: ReturnType<typeof useLegacyWallet>["walletOptions"]
  userDisconnected: boolean
  connectWallet: (options?: ConnectOptions) => Promise<WalletConnection | null>
  disconnectWallet: () => Promise<void>
  switchWallet: (options?: ConnectOptions) => Promise<WalletConnection | null>
  switchToBase: () => Promise<boolean>
}

export function useWallet(sdk: unknown, isFarcasterEnv = false): WalletApi {
  const mode = useContext(PrivyRoutingModeContext)
  const privy = useOptionalPrivyBridge()
  // The provider tree supplies gating for mini apps; this hook never starts
  // a legacy reconnect until routing is known. Neither the injected wallet nor Farcaster's SDK reconnects during the
  // environment probe. This prevents a stale legacy address/session from being
  // mistaken for a newly selected Privy wallet.
  const legacy = useLegacyWallet(sdk, isFarcasterEnv, mode === "legacy")
  const privyUserDisconnected = !privy.isConnected && wasPrivyDisconnected()
  const pendingState: WalletApi = {
    ...legacy,
    address: null,
    isConnected: false,
    isLoading: true,
    isHydrated: false,
    walletType: null,
    walletName: null,
    walletOptions: [],
    userDisconnected: false,
  }
  const connectWallet = useCallback(async (options?: ConnectOptions): Promise<WalletConnection | null> => {
    if (mode !== "privy") return mode === "pending" ? null : legacy.connectWallet(options)
    if (options?.address) {
      await privy.selectWallet(options.address)
      return null
    }
    privy.login()
    return null
  }, [legacy, privy, mode])
  const switchWallet = useCallback(async (options: ConnectOptions = {}): Promise<WalletConnection | null> => {
    if (mode !== "privy") return mode === "pending" ? null : legacy.switchWallet(options)
    if (options.address) return connectWallet(options)
    const { openPrivyWalletPicker } = await import("@/components/privy/privy-wallet-picker-store")
    openPrivyWalletPicker()
    return null
  }, [legacy, mode, connectWallet])
  const disconnectWallet = useCallback(async () => {
    if (mode === "privy") return privy.disconnect()
    if (mode === "legacy") return legacy.disconnectWallet()
  }, [legacy, privy, mode])
  const switchToBase = useCallback(async () => mode === "privy" ? privy.switchToBase() : mode === "pending" ? false : legacy.switchToBase(), [legacy, privy, mode])
  if (mode === "pending") return pendingState
  if (mode !== "privy") return legacy
  return {
    address: privy.address,
    isConnected: privy.isConnected,
    isLoading: !privy.ready || privy.isLoading,
    chainId: privy.chainId,
    walletType: privy.isConnected ? "privy" : null,
    walletName: privy.name,
    preferredWallet: "coinbase",
    baseAppProfile: null,
    isHydrated: privy.ready,
    walletOptions: [],
    userDisconnected: privyUserDisconnected,
    connectWallet,
    disconnectWallet,
    switchWallet,
    switchToBase,
  }
}
