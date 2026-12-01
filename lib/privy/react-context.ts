"use client"

import { createContext } from "react"

export type PrivyWalletView = {
  address: string
  name: string
  chainId: number | null
  isEmbedded: boolean
}

export type PrivyBridgeValue = {
  enabled: boolean
  ready: boolean
  address: string | null
  selectedAddress: string | null
  name: string | null
  chainId: number | null
  isConnected: boolean
  isLoading: boolean
  wallets: PrivyWalletView[]
  error: string | null
  sessionError: boolean
  sdkError: boolean
  walletSetupPending: boolean
  walletSetupStuck: boolean
  connect: () => void
  login: () => void
  /** Switch to an email/Google account: ends the current Privy session, then opens the full login. */
  loginWithEmailOrSocial: () => void
  selectWallet: (address: string) => Promise<void>
  switchToBase: () => Promise<boolean>
  disconnect: () => Promise<void>
  retryWalletSetup: () => void
  clearSessionError: () => void
  /** True when the active wallet is a Privy embedded wallet (email/Google login). */
  canExportKey: boolean
  /** Opens Privy's own key-export screen for the active embedded wallet. The app never sees the key. */
  exportKey: () => Promise<void>
}

export const defaultPrivyBridge: PrivyBridgeValue = {
  enabled: false,
  ready: false,
  address: null,
  selectedAddress: null,
  name: null,
  chainId: null,
  isConnected: false,
  isLoading: false,
  wallets: [],
  error: null,
  sessionError: false,
  sdkError: false,
  walletSetupPending: false,
  walletSetupStuck: false,
  connect: () => {},
  login: () => {},
  loginWithEmailOrSocial: () => {},
  selectWallet: async () => {},
  switchToBase: async () => false,
  disconnect: async () => {},
  retryWalletSetup: () => {},
  clearSessionError: () => {},
  canExportKey: false,
  exportKey: async () => {},
}

export const PrivyBridgeContext = createContext<PrivyBridgeValue>(defaultPrivyBridge)
