/**
 * Builder Code for Toad Agent on Base.dev
 * 
 * This code is used for ERC-8021 attribution to track all onchain
 * transactions made by the Toad Tracker distribution system.
 * 
 * Register your agent at: https://api.base.dev/v1/agents/builder-codes
 * Docs: https://docs.base.org/ai-agents/setup/agent-builder-codes
 */

// Builder Code assigned by Base.dev (will be set after registration)
// To get your code: POST https://api.base.dev/v1/agents/builder-codes
// with body: { "walletAddress": "<DISTRIBUTION_WALLET_ADDRESS>" }
export const BUILDER_CODE = process.env.BUILDER_CODE || ''

/**
 * Generate ERC-8021 data suffix for transaction attribution
 * 
 * Format: 0x + builder code bytes (without the 'bc_' prefix)
 * This gets appended to transaction data for onchain attribution
 * 
 * @param builderCode - The builder code (e.g., "bc_a1b2c3d4")
 * @returns Hex string to append to transaction data
 */
export function generateERC8021Suffix(builderCode?: string): string {
  const code = builderCode || BUILDER_CODE
  if (!code) return ''
  
  // Remove 'bc_' prefix if present and convert to hex
  const codeWithoutPrefix = code.startsWith('bc_') ? code.slice(3) : code
  
  // Convert the code to bytes and create hex suffix
  // ERC-8021 expects the code as hex bytes appended to tx data
  const encoder = new TextEncoder()
  const bytes = encoder.encode(codeWithoutPrefix)
  const hex = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('')
  
  return hex
}

/**
 * Append ERC-8021 attribution to transaction data
 * 
 * @param txData - Original transaction data (hex string)
 * @param builderCode - Optional builder code override
 * @returns Transaction data with ERC-8021 suffix
 */
export function appendBuilderAttribution(txData: string, builderCode?: string): string {
  const suffix = generateERC8021Suffix(builderCode)
  if (!suffix) return txData
  
  // Ensure txData starts with 0x
  const normalizedData = txData.startsWith('0x') ? txData : `0x${txData}`
  
  return `${normalizedData}${suffix}`
}

/**
 * Register agent with Base.dev and get a Builder Code
 * Call this once during setup to get your code
 * 
 * @param walletAddress - The agent's wallet address
 * @returns The builder code or null if registration failed
 */
export async function registerForBuilderCode(walletAddress: string): Promise<string | null> {
  try {
    const response = await fetch('https://api.base.dev/v1/agents/builder-codes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ walletAddress }),
    })
    
    if (!response.ok) {
      console.error('[v0] Failed to register for builder code:', response.status)
      return null
    }
    
    const data = await response.json()
    console.log('[v0] Builder code registered:', data.builderCode)
    return data.builderCode
  } catch (error) {
    console.error('[v0] Error registering for builder code:', error)
    return null
  }
}
