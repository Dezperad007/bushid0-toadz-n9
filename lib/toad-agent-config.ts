// Static fallback config (in case API is unavailable)
export const TOAD_AGENT_SUBSCRIPTION_CONFIG_FALLBACK = {
  PRICE_IN_USDC: 2,
  PRICE_IN_BASE_UNITS: 2000000,
  FEE_PERCENTAGE: 3,
  USDC_ADDRESS: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const,
  USDC_DECIMALS: 6,
  CHAIN_ID: 8453,
  DURATION_DAYS: 30,
  RECIPIENT_ADDRESS: '',
}

export type ToadAgentSubscriptionConfig = {
  priceInUsdc: number
  priceInBaseUnits: number
  feePercentage: number
  usdcAddress: `0x${string}`
  usdcDecimals: number
  chainId: number
  durationDays: number
  recipientAddress: `0x${string}`
}

// Client-side hook to fetch config from API
export async function getToadAgentConfig(): Promise<ToadAgentSubscriptionConfig> {
  try {
    const response = await fetch('/api/agent/config')
    if (!response.ok) {
      throw new Error('Failed to fetch config')
    }
    const data = await response.json()
    return {
      priceInUsdc: data.priceInUsdc,
      priceInBaseUnits: data.priceInBaseUnits,
      feePercentage: data.feePercentage,
      usdcAddress: data.usdcAddress,
      usdcDecimals: data.usdcDecimals,
      chainId: data.chainId,
      durationDays: data.durationDays,
      recipientAddress: data.recipientAddress,
    }
  } catch (error) {
    console.error('[v0] Failed to fetch toad agent config:', error)
    throw error
  }
}
