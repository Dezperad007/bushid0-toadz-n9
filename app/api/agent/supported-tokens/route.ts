import { NextResponse } from 'next/server'
import { BASE_TOKENS } from '@/lib/base-tokens'

/**
 * Curated tokens the toad agent can quote and swap (any other Base token works
 * too, by symbol or contract, via live search). Built from lib/base-tokens.ts so
 * addresses can never drift. BUSHID0TOADZ7 is left out of the agent's curated
 * list for now (owner decision pending); it stays tradeable from the Trade tab.
 */
const AGENT_LIST_EXCLUDED = new Set(['BUSHID0TOADZ7'])

export async function GET() {
  const tokens = Object.values(BASE_TOKENS)
    .filter((t) => !AGENT_LIST_EXCLUDED.has(t.symbol.toUpperCase()))
    .map((t) => ({ symbol: t.symbol, name: t.name, address: t.address, decimals: t.decimals }))

  return NextResponse.json({
    supportedTokens: tokens,
    message: 'These tokens can be swapped with the executeSwap tool (any Base token works by symbol or contract).',
    popularPairs: ['ETH ↔ USDC', 'ETH ↔ TOBY', 'USDC ↔ TOBY', 'TOBY ↔ TABOSHI', 'PATIENCE ↔ USDC'],
  })
}
