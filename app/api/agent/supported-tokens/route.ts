import { NextRequest, NextResponse } from 'next/server'

// Token mappings for the Toad Agent
export const SUPPORTED_TOKENS = {
  ETH: {
    symbol: 'ETH',
    name: 'Ethereum',
    address: '0x0000000000000000000000000000000000000000',
    decimals: 18,
    chain: 'base',
  },
  USDC: {
    symbol: 'USDC',
    name: 'USD Coin',
    address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    decimals: 6,
    chain: 'base',
  },
  TOBY: {
    symbol: 'TOBY',
    name: 'Toby',
    address: '0xb8d98a102b0079b69ffbc760c8d857a31653e56e',
    decimals: 18,
    chain: 'base',
  },
  TABOSHI: {
    symbol: 'TABOSHI',
    name: 'Taboshi',
    // Verified on-chain; 0x0c03ce…639f7b (previous value) is actually TIG.
    address: '0x3a1a33cf4553db61f0db2c1e1721cd480b02789f',
    decimals: 18,
    chain: 'base',
  },
  PATIENCE: {
    symbol: 'PATIENCE',
    name: 'Patience',
    // Verified on-chain; 0xc7ed5c…aaa50a (previous value) has no contract code.
    address: '0x6D96f18F00B815B2109A3766E79F6A7aD7785624',
    decimals: 18,
    chain: 'base',
  },
  WETH: {
    symbol: 'WETH',
    name: 'Wrapped Ethereum',
    address: '0x4200000000000000000000000000000000000006',
    decimals: 18,
    chain: 'base',
  },
  DAI: {
    symbol: 'DAI',
    name: 'DAI Stablecoin',
    address: '0x50c5725949A6F0c72E6C4a641F14122319E47A3C',
    decimals: 18,
    chain: 'base',
  },
}

export async function GET(req: NextRequest) {
  // Return supported tokens for the agent
  const tokens = Object.values(SUPPORTED_TOKENS).map(t => ({
    symbol: t.symbol,
    name: t.name,
    decimals: t.decimals,
  }))

  return NextResponse.json({
    supportedTokens: tokens,
    message: 'These tokens can be swapped via executeTrade tool',
    popularPairs: [
      'ETH ↔ USDC',
      'ETH ↔ TOBY',
      'USDC ↔ TOBY',
      'TOBY ↔ TABOSHI',
      'PATIENCE ↔ USDC',
    ],
  })
}
