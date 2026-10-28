/**
 * Alchemy x402 Gateway Client
 * 
 * Uses SIWE (Sign-In With Ethereum) authentication to access
 * Alchemy's pay-per-call API gateway at https://x402.alchemy.com
 */

import { createWalletClient, http, type PrivateKeyAccount } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { base } from 'viem/chains'

const X402_GATEWAY = 'https://x402.alchemy.com'

// Dedicated payer wallet for x402 gateway calls. Deliberately NOT the token
// distribution wallet: a compromise or drain of one must not affect the other.
// Fund this wallet with only a small USDC float for API calls.
const AGENT_PRIVATE_KEY = process.env.X402_PAYER_PRIVATE_KEY

interface SIWEMessage {
  domain: string
  address: string
  statement: string
  uri: string
  version: string
  chainId: number
  nonce: string
  issuedAt: string
  expirationTime: string
}

// Generate SIWE message
function createSIWEMessage(address: string): SIWEMessage {
  const now = new Date()
  const expiry = new Date(now.getTime() + 60 * 60 * 1000) // 1 hour
  
  return {
    domain: 'x402.alchemy.com',
    address,
    statement: 'Sign in to Alchemy x402 Gateway',
    uri: 'https://x402.alchemy.com',
    version: '1',
    chainId: 8453, // Base
    nonce: Math.random().toString(36).substring(2, 15),
    issuedAt: now.toISOString(),
    expirationTime: expiry.toISOString(),
  }
}

// Format SIWE message for signing
function formatSIWEMessage(message: SIWEMessage): string {
  return `${message.domain} wants you to sign in with your Ethereum account:
${message.address}

${message.statement}

URI: ${message.uri}
Version: ${message.version}
Chain ID: ${message.chainId}
Nonce: ${message.nonce}
Issued At: ${message.issuedAt}
Expiration Time: ${message.expirationTime}`
}

// Sign SIWE message and create auth token
async function createAuthToken(account: PrivateKeyAccount): Promise<string> {
  const message = createSIWEMessage(account.address)
  const formattedMessage = formatSIWEMessage(message)
  
  const signature = await account.signMessage({
    message: formattedMessage,
  })
  
  // Encode as base64 token
  const token = Buffer.from(JSON.stringify({
    message,
    signature,
  })).toString('base64')
  
  return token
}

// Cache for auth tokens
let cachedToken: { token: string; expiry: number } | null = null

async function getAuthToken(): Promise<string> {
  if (!AGENT_PRIVATE_KEY) {
    throw new Error('X402_PAYER_PRIVATE_KEY not set for x402 gateway')
  }
  
  // Return cached token if still valid
  if (cachedToken && Date.now() < cachedToken.expiry) {
    return cachedToken.token
  }
  
  const account = privateKeyToAccount(AGENT_PRIVATE_KEY as `0x${string}`)
  const token = await createAuthToken(account)
  
  // Cache for 50 minutes (token valid for 1 hour)
  cachedToken = {
    token,
    expiry: Date.now() + 50 * 60 * 1000,
  }
  
  return token
}

// Make authenticated request to x402 gateway
async function x402Request(
  endpoint: string,
  options: RequestInit = {}
): Promise<Response> {
  const token = await getAuthToken()
  
  const response = await fetch(`${X402_GATEWAY}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `SIWE ${token}`,
      ...options.headers,
    },
  })
  
  // Handle 402 Payment Required (for future implementation)
  if (response.status === 402) {
    // In a full implementation, we would extract the payment details
    // from the response headers and execute the payment
    throw new Error('x402 payment required - not yet implemented')
  }
  
  return response
}

/**
 * Fetch token balances for a wallet address on Base
 */
export async function getTokenBalances(address: string): Promise<any> {
  try {
    const response = await x402Request('/base-mainnet/v2', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'alchemy_getTokenBalances',
        params: [address],
      }),
    })
    
    if (!response.ok) {
      throw new Error(`x402 request failed: ${response.status}`)
    }
    
    return await response.json()
  } catch (error) {
    console.error('[x402] getTokenBalances error:', error)
    throw error
  }
}

/**
 * Fetch token metadata
 */
export async function getTokenMetadata(contractAddress: string): Promise<any> {
  try {
    const response = await x402Request('/base-mainnet/v2', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'alchemy_getTokenMetadata',
        params: [contractAddress],
      }),
    })
    
    if (!response.ok) {
      throw new Error(`x402 request failed: ${response.status}`)
    }
    
    return await response.json()
  } catch (error) {
    console.error('[x402] getTokenMetadata error:', error)
    throw error
  }
}

/**
 * Fetch token prices by symbol
 */
export async function getTokenPrices(symbols: string[]): Promise<any> {
  try {
    const params = new URLSearchParams()
    symbols.forEach(s => params.append('symbols', s))
    
    const response = await x402Request(`/prices/v1/tokens/by-symbol?${params}`)
    
    if (!response.ok) {
      throw new Error(`x402 request failed: ${response.status}`)
    }
    
    return await response.json()
  } catch (error) {
    console.error('[x402] getTokenPrices error:', error)
    throw error
  }
}

/**
 * Fetch multi-chain portfolio for an address
 */
export async function getPortfolio(address: string): Promise<any> {
  try {
    const response = await x402Request('/data/v1/assets/tokens/by-address', {
      method: 'POST',
      body: JSON.stringify({
        addresses: [address],
        withMetadata: true,
        withPrices: true,
      }),
    })
    
    if (!response.ok) {
      throw new Error(`x402 request failed: ${response.status}`)
    }
    
    return await response.json()
  } catch (error) {
    console.error('[x402] getPortfolio error:', error)
    throw error
  }
}

/**
 * Fetch transaction history for an address
 */
export async function getTransactionHistory(address: string, limit = 10): Promise<any> {
  try {
    const response = await x402Request('/base-mainnet/v2', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'alchemy_getAssetTransfers',
        params: [{
          fromAddress: address,
          category: ['external', 'erc20', 'erc721'],
          maxCount: `0x${limit.toString(16)}`,
          order: 'desc',
        }],
      }),
    })
    
    if (!response.ok) {
      throw new Error(`x402 request failed: ${response.status}`)
    }
    
    return await response.json()
  } catch (error) {
    console.error('[x402] getTransactionHistory error:', error)
    throw error
  }
}

export { x402Request }
