"use client"

import { createContext, useCallback, useContext, useState, type ReactNode } from "react"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { useWallet, type WalletApi } from "@/hooks/use-wallet"
import { useOptionalPrivyBridge } from "@/components/privy/use-privy-bridge"
import { openPrivyWalletPicker } from "@/components/privy/privy-wallet-picker-store"
import { WalletPicker } from "@/components/wallet/wallet-picker"
import { readActiveWallet } from "@/lib/wallet-providers"

/**
 * One shared wallet for the whole app: the header chip, the toad agent, vault,
 * leaderboard and game all read this. Connecting, switching or disconnecting in
 * any of them updates the others. Do not call useWallet() in a page or the agent
 * — that would create a second, drifting copy of the same state.
 */
export type AppWallet = WalletApi & {
  sdk: unknown
  isFarcasterEnvironment: boolean
  isCoinbaseEnvironment: boolean
  /** Same policy as the header: Privy login, host auto-connect, or the shared picker. */
  requestConnect: () => void
  requestSwitch: () => void
}

const AppWalletContext = createContext<AppWallet | null>(null)

export function useAppWallet(): AppWallet {
  const ctx = useContext(AppWalletContext)
  if (!ctx) throw new Error("useAppWallet must be used within AppWalletProvider")
  return ctx
}

export function AppWalletProvider({ children }: { children: ReactNode }) {
  const { sdk, isFarcasterEnvironment, isCoinbaseEnvironment } = useFarcasterSDK()
  const wallet = useWallet(sdk, isFarcasterEnvironment)
  const privy = useOptionalPrivyBridge()
  const [pickerOpen, setPickerOpen] = useState(false)

  const requestConnect = useCallback(() => {
    if (privy.enabled) {
      if (privy.selectedAddress && privy.sessionError) {
        void privy.selectWallet(privy.selectedAddress).catch(() => {})
      } else {
        privy.login()
      }
      return
    }
    if (wallet.isLoading) return
    if (!isFarcasterEnvironment && !isCoinbaseEnvironment && wallet.walletOptions.length > 1) {
      setPickerOpen(true)
      return
    }
    void wallet.connectWallet().catch(() => {})
  }, [privy, wallet, isFarcasterEnvironment, isCoinbaseEnvironment])

  const requestSwitch = useCallback(() => {
    if (privy.enabled) {
      openPrivyWalletPicker()
      return
    }
    setPickerOpen(true)
  }, [privy.enabled])

  const value: AppWallet = {
    ...wallet,
    sdk,
    isFarcasterEnvironment,
    isCoinbaseEnvironment,
    requestConnect,
    requestSwitch,
  }

  return (
    <AppWalletContext.Provider value={value}>
      {children}
      {!privy.enabled && (
        <WalletPicker
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          options={wallet.walletOptions}
          current={
            wallet.isConnected
              ? { ...(readActiveWallet() ?? { method: wallet.walletType ?? "" }), address: wallet.address, name: wallet.walletName }
              : null
          }
          onDisconnect={wallet.disconnectWallet}
          title={wallet.isConnected ? "Switch wallet" : "Enter the Swamp"}
          onSelect={(option, address, fresh) =>
            wallet.connectWallet({
              method: option.method,
              rdns: option.rdns,
              picker: wallet.isConnected && !address,
              address,
              fresh,
            }).then(() => undefined)
          }
        />
      )}
    </AppWalletContext.Provider>
  )
}
