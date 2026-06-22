"use client"

import { OnchainKitProvider } from "@coinbase/onchainkit"
import { WagmiProvider } from "wagmi"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { base } from "viem/chains"
import { wagmiConfig } from "@/lib/wagmi-config"
import { useState } from "react"

export function Providers({ children }: { children: React.ReactNode }) {
  // Create query client once per app instance
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        // Disable refetching on window focus for better UX
        refetchOnWindowFocus: false,
        // Retry failed requests once
        retry: 1,
      },
    },
  }))

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <OnchainKitProvider chain={base}>
          {children}
        </OnchainKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  )
}
