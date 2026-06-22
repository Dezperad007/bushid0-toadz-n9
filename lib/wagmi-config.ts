"use client"

import { http, createConfig, createStorage } from "wagmi"
import { base, baseSepolia } from "wagmi/chains"
import { coinbaseWallet, injected } from "wagmi/connectors"

// Use Base mainnet by default, with Sepolia for testing
const chains = [base, baseSepolia] as const

// Create wagmi config with Coinbase Wallet as primary connector
export const wagmiConfig = createConfig({
  chains,
  connectors: [
    // Coinbase Smart Wallet - primary for Base App users
    coinbaseWallet({
      appName: "Bushido Toad Tracker",
      // Use smart wallet for gasless UX
      preference: "smartWalletOnly",
    }),
    // Injected wallet fallback (MetaMask, etc.)
    injected({
      shimDisconnect: true,
    }),
  ],
  transports: {
    [base.id]: http(),
    [baseSepolia.id]: http(),
  },
  // Persist wallet connection
  storage: typeof window !== "undefined" 
    ? createStorage({ storage: window.localStorage })
    : undefined,
  ssr: true,
})

// Export chain for use elsewhere
export { base, baseSepolia }
