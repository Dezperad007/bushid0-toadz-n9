"use client"

import { useEffect, useState } from "react"
import { OnchainKitProvider } from "@coinbase/onchainkit"
import { WagmiProvider } from "wagmi"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { base } from "viem/chains"
import { wagmiConfig } from "@/lib/wagmi-config"
import { isPrivyEnabled } from "@/lib/privy/client-env"
import dynamic from "next/dynamic"

const PrivyProviderStack = dynamic(
  () => import("@/components/privy/privy-provider-stack").then((m) => m.PrivyProviderStack),
)

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
  }))
  const [isMiniApp, setIsMiniApp] = useState(true)
  const [hostResolved, setHostResolved] = useState(!isPrivyEnabled)
  useEffect(() => {
    let live = true
    void import("@farcaster/miniapp-sdk").then(({ sdk }) => sdk.isInMiniApp()).then((inside) => {
      if (live) { setIsMiniApp(inside); setHostResolved(true) }
    }).catch(() => {
      if (live) { setIsMiniApp(false); setHostResolved(true) }
    })
    return () => { live = false }
  }, [])
  return (
    <OnchainKitProvider chain={base}>
      {hostResolved && !isMiniApp ? (
        <PrivyProviderStack queryClient={queryClient}>{children}</PrivyProviderStack>
      ) : (
        <WagmiProvider config={wagmiConfig}>
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </WagmiProvider>
      )}
    </OnchainKitProvider>
  )
}
