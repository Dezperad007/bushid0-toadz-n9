/**
 * Bankr Client - Cross-chain wallet with gas sponsorship and native swaps
 * Works on Base, Ethereum, Solana, Polygon, Unichain
 */

interface BankrSwapQuote {
  route: {
    path: string[]
    amounts: string[]
  }
  outputAmount: string
  gas: string
  gasUSD: string
  priceImpact: number
  minAmountOut: string
}

interface BankrWalletBalance {
  chain: string
  token: string
  balance: string
  balanceUSD: number
}

interface BankrSwapTx {
  to: string
  data: string
  value: string
  gas: string
  gasPrice: string
  nonce: number
  chainId: number
}

const BANKR_API_BASE = "https://api.bankr.bot/v1"
const BANKR_RPC_ENDPOINTS = {
  base: "https://mainnet.base.org",
  ethereum: "https://eth-mainnet.g.alchemy.com/v2/demo",
  solana: "https://api.mainnet-beta.solana.com",
  polygon: "https://polygon-mainnet.g.alchemy.com/v2/demo",
  unichain: "https://mainnet.unichain.org",
}

export async function getBankrQuote(
  fromToken: string,
  toToken: string,
  amount: string,
  chain: string = "base"
): Promise<BankrSwapQuote | null> {
  try {
    const apiKey = process.env.BANKR_API_KEY
    if (!apiKey) {
      console.log("[v0] BANKR_API_KEY not set, skipping Bankr quote")
      return null
    }

    const response = await fetch(`${BANKR_API_BASE}/swap/quote`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fromToken,
        toToken,
        amount,
        chain,
        slippage: 0.5, // 0.5% slippage tolerance
      }),
    })

    if (!response.ok) {
      const error = await response.text()
      console.error("[v0] Bankr quote error:", error)
      return null
    }

    const data = await response.json()
    return data as BankrSwapQuote
  } catch (error) {
    console.error("[v0] Bankr quote exception:", error)
    return null
  }
}

export async function getBankrSwapTransaction(
  fromToken: string,
  toToken: string,
  amount: string,
  walletAddress: string,
  chain: string = "base"
): Promise<BankrSwapTx | null> {
  try {
    const apiKey = process.env.BANKR_API_KEY
    if (!apiKey) {
      console.log("[v0] BANKR_API_KEY not set, skipping Bankr swap")
      return null
    }

    const response = await fetch(`${BANKR_API_BASE}/swap/execute`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fromToken,
        toToken,
        amount,
        walletAddress,
        chain,
        slippage: 0.5,
      }),
    })

    if (!response.ok) {
      const error = await response.text()
      console.error("[v0] Bankr swap error:", error)
      return null
    }

    const data = await response.json()
    
    // Bankr includes gas sponsorship info
    return {
      to: data.to,
      data: data.data,
      value: data.value || "0x0",
      gas: data.gas,
      gasPrice: data.gasPrice || "0x0", // Likely sponsored/free on Bankr
      nonce: data.nonce,
      chainId: data.chainId,
    }
  } catch (error) {
    console.error("[v0] Bankr swap exception:", error)
    return null
  }
}

export async function getBankrWalletBalance(
  walletAddress: string,
  chain: string = "base"
): Promise<BankrWalletBalance[] | null> {
  try {
    const apiKey = process.env.BANKR_API_KEY
    if (!apiKey) {
      console.log("[v0] BANKR_API_KEY not set, skipping Bankr balance")
      return null
    }

    const response = await fetch(`${BANKR_API_BASE}/wallet/balance`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        walletAddress,
        chain: chain || "base",
      }),
    })

    if (!response.ok) {
      console.error("[v0] Bankr balance error:", response.statusText)
      return null
    }

    const data = await response.json()
    return data.balances as BankrWalletBalance[]
  } catch (error) {
    console.error("[v0] Bankr balance exception:", error)
    return null
  }
}

export async function getBankrCrossChainBalances(
  walletAddress: string
): Promise<Record<string, BankrWalletBalance[]> | null> {
  try {
    const apiKey = process.env.BANKR_API_KEY
    if (!apiKey) {
      console.log("[v0] BANKR_API_KEY not set, skipping cross-chain balance")
      return null
    }

    const chains = ["base", "ethereum", "solana", "polygon", "unichain"]
    const results: Record<string, BankrWalletBalance[]> = {}

    // Fetch balances in parallel for all chains
    const promises = chains.map(async (chain) => {
      const balances = await getBankrWalletBalance(walletAddress, chain)
      if (balances) {
        results[chain] = balances
      }
    })

    await Promise.all(promises)
    return results
  } catch (error) {
    console.error("[v0] Bankr cross-chain balance exception:", error)
    return null
  }
}

export async function launchTokenOnBankr(
  tokenName: string,
  tokenSymbol: string,
  initialSupply: string,
  walletAddress: string
): Promise<{ tokenAddress: string; txHash: string } | null> {
  try {
    const apiKey = process.env.BANKR_API_KEY
    if (!apiKey) {
      console.log("[v0] BANKR_API_KEY not set, skipping token launch")
      return null
    }

    const response = await fetch(`${BANKR_API_BASE}/token/launch`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: tokenName,
        symbol: tokenSymbol,
        initialSupply,
        creator: walletAddress,
        redirectTradingFeesTo: walletAddress, // Earn trading fees
      }),
    })

    if (!response.ok) {
      const error = await response.text()
      console.error("[v0] Bankr token launch error:", error)
      return null
    }

    const data = await response.json()
    return {
      tokenAddress: data.tokenAddress,
      txHash: data.txHash,
    }
  } catch (error) {
    console.error("[v0] Bankr token launch exception:", error)
    return null
  }
}

/**
 * Check if Bankr should be used for this swap
 * Bankr is better for: smaller tokens, cross-chain, gas-sponsored needs
 * 0x is better for: large liquidity pools, complex routing
 */
export function shouldUseBankr(
  fromToken: string,
  toToken: string,
  amount: string
): boolean {
  // Check if it's a small token (like TOBY)
  const isSmallToken = [
    "0xb8d98a102b0079b69ffbc760c8d857a31653e56e", // TOBY
    "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f", // TABOSHI (verified on-chain)
    "0x6d96f18f00b815b2109a3766e79f6a7ad7785624", // PATIENCE (verified on-chain)
  ].includes(fromToken.toLowerCase() || toToken.toLowerCase())

  // Check if amount is small (gas sponsorship more valuable)
  const isSmallAmount = parseFloat(amount) < 100

  return isSmallToken || isSmallAmount
}
