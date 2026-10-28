import { ethers } from 'ethers'

// Contract ABI for ToadTrackerClaim
export const TOADTRACKER_CLAIM_ABI = [
  "function claim(uint256 points, address tokenAddress, uint256 tokenAmount) external payable",
  "function batchClaim(address[] calldata users, address[] calldata tokenAddresses, uint256[] calldata amounts) external",
  "function withdrawFees() external",
  "function recoverTokens(address tokenAddress) external",
  "function pause() external",
  "function unpause() external",
  "function getTokenBalance(address tokenAddress) external view returns (uint256)",
  "function totalClaims() external view returns (uint256)",
  "function totalFeesCollected() external view returns (uint256)",
  "function CLAIM_FEE() external view returns (uint256)",
  "event ClaimProcessed(address indexed user, address indexed tokenAddress, uint256 amount, uint256 pointsUsed, uint256 feeCollected)"
] as const

// DEPLOYED CONTRACT ADDRESS on Base
export const TOADTRACKER_CONTRACT_ADDRESS = '0x51DdcfF186430B1dc301a0924B7Dae2F7d88979B'

export const TOKEN_ADDRESSES = {
  TOBY: '0x4b5ddfe1e18427c8ae4eff47d0f718f7c44e42b0',
  TABOSHI: '0x92fb77df65ec793b87216f8db7d3c3f124805c99',
  PATIENCE: '0xcf148d8e9455d95b309d57fc9d79c1a50b8d1d3f',
  BUSHID0TOADZ7: '0x28736234cb2d7b305ce07157f6bc07daca08f3b7',
} as const

/**
 * Get random token from the available tokens
 * TEMPORARY: Only BUSHID0TOADZ7 until we fix drainage issue
 */
export function getRandomToken(): { symbol: string; address: string } {
  // Only returning BUSHID0TOADZ7 until issue is resolved
  return { symbol: 'BUSHID0TOADZ7', address: TOKEN_ADDRESSES.BUSHID0TOADZ7 }
  
  // Original code commented out:
  // const tokens = [
  //   { symbol: 'TOBY', address: TOKEN_ADDRESSES.TOBY },
  //   { symbol: 'TABOSHI', address: TOKEN_ADDRESSES.TABOSHI },
  //   { symbol: 'PATIENCE', address: TOKEN_ADDRESSES.PATIENCE },
  //   { symbol: 'BUSHID0TOADZ7', address: TOKEN_ADDRESSES.BUSHID0TOADZ7 },
  // ]
  // return tokens[Math.floor(Math.random() * tokens.length)]
}

/**
 * Prepare claim transaction for user to sign
 */
export async function prepareClaimTransaction(
  points: number,
  tokenAddress: string,
  tokenAmount: string,
  provider: ethers.BrowserProvider
) {
  const contract = new ethers.Contract(
    TOADTRACKER_CONTRACT_ADDRESS,
    TOADTRACKER_CLAIM_ABI,
    provider
  )

  const claimFee = ethers.parseEther('0.00001')
  
  return {
    contract,
    method: 'claim',
    args: [points, tokenAddress, ethers.parseUnits(tokenAmount, 18)],
    value: claimFee,
  }
}
