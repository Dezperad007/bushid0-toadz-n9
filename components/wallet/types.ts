/** One row of /api/wallet/tokens. */
export type WalletToken = {
  address: string
  symbol: string
  name: string
  decimals: number
  rawBalance: string
  balance: string
  balanceUSD: number
  price: number | null
  logo: string | null
  isNative: boolean
  verified?: boolean
  suspicious?: boolean
}

export type WalletScreen = "home" | "receive" | "send" | "activity" | "backup"
