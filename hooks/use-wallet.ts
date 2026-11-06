"use client"

import { useCallback } from "react"
import { useLegacyWallet, type ConnectOptions, type WalletState, type WalletType } from "./use-legacy-wallet"
import { useOptionalPrivyBridge } from "@/components/privy/use-privy-bridge"
import { wasPrivyDisconnected } from "@/lib/privy/config"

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
  const privy = useOptionalPrivyBridge()
  const legacy = useLegacyWallet(sdk, isFarcasterEnv, !privy.enabled)
  const privyUserDisconnected = !privy.isConnected && wasPrivyDisconnected()
  const connectWallet = useCallback(async (options?: ConnectOptions): Promise<WalletConnection | null> => {
    if (!privy.enabled) return legacy.connectWallet(options)
    if (options?.address) {
      await privy.selectWallet(options.address)
      return null
    }
    // The modal's completion updates this same shared hook on every consumer.
    privy.login()
    return null
  }, [legacy, privy])
  const switchWallet = useCallback(async (options: ConnectOptions = {}): Promise<WalletConnection | null> => {
    if (!privy.enabled) return legacy.switchWallet(options)
    if (options.address) return connectWallet(options)
    const { openPrivyWalletPicker } = await import("@/components/privy/privy-wallet-picker-store")
    openPrivyWalletPicker()
    return null
  }, [legacy, privy, connectWallet])
  const disconnectWallet = useCallback(async () => {
    if (privy.enabled) return privy.disconnect()
    return legacy.disconnectWallet()
  }, [legacy, privy])
  const switchToBase = useCallback(async () => privy.enabled ? privy.switchToBase() : legacy.switchToBase(), [legacy, privy])
  if (!privy.enabled) return legacy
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
