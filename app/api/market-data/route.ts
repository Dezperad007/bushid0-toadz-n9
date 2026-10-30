import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { NextRequest, NextResponse } from 'next/server'

// CoinGecko API for price data (free tier)
const COINGECKO_API = 'https://api.coingecko.com/api/v3'

// Common token ID mappings for CoinGecko
const TOKEN_IDS: Record<string, string> = {
  ETH: 'ethereum',
  WETH: 'weth',
  USDC: 'usd-coin',
  USDT: 'tether',
  DAI: 'dai',
  WBTC: 'wrapped-bitcoin',
  BTC: 'bitcoin',
  SOL: 'solana',
  MATIC: 'matic-network',
  ARB: 'arbitrum',
  OP: 'optimism',
  LINK: 'chainlink',
  UNI: 'uniswap',
  AAVE: 'aave',
  TOBY: 'toby-base', // Toby the Dog
}

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams
  const symbols = searchParams.get('symbols')?.split(',') || ['ETH', 'USDC']
  const includeMarketData = searchParams.get('marketData') === 'true'
  
  try {
    // Map symbols to CoinGecko IDs
    const ids = symbols
      .map(s => TOKEN_IDS[s.toUpperCase()])
      .filter(Boolean)
      .join(',')
    
    if (!ids) {
      return NextResponse.json({ error: 'No valid token symbols provided' }, { status: 400 })
    }
    
    // Fetch price data
    const priceUrl = new URL(`${COINGECKO_API}/simple/price`)
    priceUrl.searchParams.set('ids', ids)
    priceUrl.searchParams.set('vs_currencies', 'usd')
    priceUrl.searchParams.set('include_24hr_change', 'true')
    priceUrl.searchParams.set('include_market_cap', includeMarketData ? 'true' : 'false')
    
    const priceResponse = await fetch(priceUrl.toString(), {
      headers: {
        'Accept': 'application/json',
      },
      next: { revalidate: 30 }, // Cache for 30 seconds
    })
    
    if (!priceResponse.ok) {
      throw new Error(`CoinGecko API error: ${priceResponse.status}`)
    }
    
    const priceData = await priceResponse.json()
    
    // Transform to more usable format
    const prices: Record<string, {
      price: number
      change24h: number
      marketCap?: number
    }> = {}
    
    for (const symbol of symbols) {
      const id = TOKEN_IDS[symbol.toUpperCase()]
      if (id && priceData[id]) {
        prices[symbol.toUpperCase()] = {
          price: priceData[id].usd || 0,
          change24h: priceData[id].usd_24h_change || 0,
          marketCap: priceData[id].usd_market_cap,
        }
      }
    }
    
    return NextResponse.json({
      prices,
      timestamp: Date.now(),
    })
  } catch (error) {
    console.error('[market-data] Error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch market data' },
      { status: 500 }
    )
  }
}

// Fetch detailed market data for a single token
export async function POST(req: NextRequest) {
  try {
    const __jb94 = await parseJsonBody(req)
    if (!__jb94.ok) return badJsonResponse()
    const { symbol, address } = __jb94.data
    
    const id = TOKEN_IDS[symbol?.toUpperCase()]
    
    if (!id) {
      return NextResponse.json({ error: 'Token not found' }, { status: 404 })
    }
    
    const response = await fetch(
      `${COINGECKO_API}/coins/${id}?localization=false&tickers=false&community_data=false&developer_data=false`,
      {
        headers: { 'Accept': 'application/json' },
        next: { revalidate: 60 },
      }
    )
    
    if (!response.ok) {
      throw new Error(`CoinGecko API error: ${response.status}`)
    }
    
    const data = await response.json()
    
    return NextResponse.json({
      symbol: symbol.toUpperCase(),
      name: data.name,
      price: data.market_data?.current_price?.usd || 0,
      change24h: data.market_data?.price_change_percentage_24h || 0,
      change7d: data.market_data?.price_change_percentage_7d || 0,
      marketCap: data.market_data?.market_cap?.usd || 0,
      volume24h: data.market_data?.total_volume?.usd || 0,
      high24h: data.market_data?.high_24h?.usd || 0,
      low24h: data.market_data?.low_24h?.usd || 0,
      ath: data.market_data?.ath?.usd || 0,
      athDate: data.market_data?.ath_date?.usd,
      image: data.image?.small,
    })
  } catch (error) {
    console.error('[market-data] POST Error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch token data' },
      { status: 500 }
    )
  }
}
