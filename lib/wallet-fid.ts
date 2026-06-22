import { ethers } from "ethers"

/**
 * CANONICAL pseudo-FID generator for wallet-only users.
 *
 * Every part of the app (points, claims, game stats, profile edits, leaderboard)
 * MUST derive a wallet user's FID from this single function so that all of their
 * data lands on the SAME `user_profiles` row.
 *
 * History / why this exact formula:
 * The points system has always used keccak256(address) -> first 4 bytes -> mod 1e6
 * + 2_000_000 (range 2_000_000-2_999_999). Real user data already lives under these
 * FIDs (e.g. wallet 0x6593... -> 2428880), so this is the canonical algorithm.
 *
 * Previously, other routes used incompatible algorithms (random FIDs, negative
 * charCode hashes, a 1M-11M charCode hash), which scattered a single wallet's data
 * across multiple rows and broke leaderboard / game / profile syncing.
 */
export function walletToFid(address: string): number {
  const addressHash = ethers.keccak256(ethers.toUtf8Bytes(address.toLowerCase()))
  return (Math.abs(Number.parseInt(addressHash.slice(2, 10), 16)) % 1000000) + 2000000
}
