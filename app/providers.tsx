"use client"

import { useEffect, useState } from "react"
import { OnchainKitProvider } from "@coinbase/onchainkit"
import { WagmiProvider } from "wagmi"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { base } from "viem/chains"
import { wagmiConfig } from "@/lib/wagmi-config"
import { isPrivyEnabled } from "@/lib/privy/client-env"
import { immediateHostMode } from "@/lib/privy/environment"
import { rememberPrivyOAuthReturn } from "@/lib/privy/selection"
import { PrivyRoutingModeContext, resolvePrivyRoutingMode, type PrivyRoutingMode } from "@/lib/privy/routing-mode"
import dynamic from "next/dynamic"
import { AppWalletProvider } from "@/components/wallet/app-wallet-provider"

const PrivyProviderStack = dynamic(
  () => import("@/components/privy/privy-provider-stack").then((m) => m.PrivyProviderStack),
)

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
  }))
  const [mode, setMode] = useState<"pending" | "legacy" | "browser">(isPrivyEnabled ? "pending" : "legacy")
  useEffect(() => {
    if (!isPrivyEnabled) return
    // Finish a Google/social redirect immediately: Privy must mount to
    // exchange ?privy_oauth_* (and we remember the flag in case the SDK
    // later strips the query string). Do not wait on the mini-app probe.
    if (rememberPrivyOAuthReturn(window.location.search)) { setMode("browser"); return }
    // Coinbase Wallet's in-app browser keeps its existing injected wallet rail.
    // Resolve it immediately: leaving it "pending" would block the wallet hook,
    // the SDK probe and the agent forever.
    const immediate = immediateHostMode(window, navigator)
    if (immediate) { setMode(immediate); return }
    let live = true
    // Before the SDK responds, this is the server's legacy tree, but wallet
    // reconnects and sensitive actions are gated by the routing context. There
    // is one tree at any time: Privy never mounts in a confirmed mini app.
    const potentialMiniApp = !!(window as any).ReactNativeWebView || window.parent !== window
    const timeout = setTimeout(() => {
      if (live) setMode(potentialMiniApp ? "legacy" : "browser")
    }, 3500)
    void import("@farcaster/miniapp-sdk").then(({ sdk }) => sdk.isInMiniApp()).then((inside) => {
      clearTimeout(timeout)
      if (live) setMode(inside ? "legacy" : "browser")
    }).catch(() => {
      clearTimeout(timeout)
      // A framed/webview host fails closed to the existing SDK flow, never to
      // a new wallet ecosystem. Plain standalone browsers keep wallet choice.
      if (live) setMode(potentialMiniApp ? "legacy" : "browser")
    })
    return () => { live = false; clearTimeout(timeout) }
  }, [])
  const routingMode = resolvePrivyRoutingMode(isPrivyEnabled, mode !== "pending", mode === "legacy")
  return (
    <PrivyRoutingModeContext.Provider value={routingMode}>
      <OnchainKitProvider chain={base}>
        {routingMode === "privy" ? (
          <PrivyProviderStack queryClient={queryClient}><AppWalletProvider>{children}</AppWalletProvider></PrivyProviderStack>
        ) : (
          <WagmiProvider config={wagmiConfig} reconnectOnMount={routingMode === "legacy"}>
            <QueryClientProvider client={queryClient}>
              <AppWalletProvider>{children}</AppWalletProvider>
            </QueryClientProvider>
          </WagmiProvider>
        )}
      </OnchainKitProvider>
    </PrivyRoutingModeContext.Provider>
  )
}
