"use client"

import { useMemo, type ReactNode } from "react"
import { PrivyProvider, type PrivyClientConfig } from "@privy-io/react-auth"
import { WagmiProvider, createConfig } from "@privy-io/wagmi"
import { QueryClientProvider } from "@tanstack/react-query"
import { http } from "wagmi"
import { base, baseSepolia } from "viem/chains"
import { privyAppId, walletConnectProjectId } from "@/lib/privy/client-env"
import { PRIVY_APPEARANCE, PRIVY_BASE_ONLY, PRIVY_LOGIN_METHODS, PRIVY_SUPPORTED_CHAINS } from "@/lib/privy/config"
import { PrivyBridge } from "./privy-bridge"
import { PrivyWalletPicker } from "./privy-wallet-picker"

export function PrivyProviderStack({ children, queryClient }: { children: ReactNode; queryClient: React.ComponentProps<typeof QueryClientProvider>["client"] }) {
  // Base mainnet only in production builds; Base Sepolia stays available in local dev.
  const config = useMemo(
    () =>
      PRIVY_BASE_ONLY
        ? createConfig({ chains: [base], transports: { [base.id]: http() }, ssr: true })
        : createConfig({ chains: [base, baseSepolia], transports: { [base.id]: http(), [baseSepolia.id]: http() }, ssr: true }),
    [],
  )
  const privyConfig: PrivyClientConfig = {
    appearance: { ...PRIVY_APPEARANCE, walletList: [...PRIVY_APPEARANCE.walletList] },
    loginMethods: [...PRIVY_LOGIN_METHODS],
    embeddedWallets: {
      ethereum: { createOnLogin: "users-without-wallets" },
      // The embedded session LOGIN explicitly overrides this to false; payments
      // and transaction actions still use Privy's visible confirmation UI.
      showWalletUIs: true,
    },
    externalWallets: { coinbaseWallet: { config: { preference: { options: "all" } } } },
    defaultChain: base,
    supportedChains: [...PRIVY_SUPPORTED_CHAINS],
    walletConnectCloudProjectId: walletConnectProjectId || undefined,
  }
  return (
    <PrivyProvider appId={privyAppId} config={privyConfig}>
      <QueryClientProvider client={queryClient}>
        <WagmiProvider config={config}>
          {/* The picker reads the bridge context, so it must render inside it.
              As a sibling it saw the default (disabled) bridge and never opened. */}
          <PrivyBridge>
            {children}
            <PrivyWalletPicker />
          </PrivyBridge>
        </WagmiProvider>
      </QueryClientProvider>
    </PrivyProvider>
  )
}
