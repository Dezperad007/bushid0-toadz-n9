import { createClient } from "@supabase/supabase-js"
import { ethers } from "ethers"

/**
 * Single source of truth for "can this user claim right now, and what can we
 * actually pay out?"
 *
 * Both the preflight endpoint (called BEFORE the user is charged a fee) and the
 * real claim endpoint (called AFTER) run these exact same checks. Keeping them in
 * one place is the point: the original bug was that the reward token was drawn
 * at random AFTER the fee was verified, with no check that the distribution
 * wallet actually held that token -- so ~50% of claims charged the fee and then
 * failed with "Not enough TABOSHI in distribution wallet".
 */

const supabase = createClient(process.env.SUPABASE_URL!, serviceRoleKey())

export const CLAIM_TOKENS = {
  TOBY: {
    symbol: "TOBY",
    name: "TOBY",
    emoji: "🔵",
    contractAddress: "0xb8D98a102b0079B69FFbc760C8d857A31653e56e",
    weight: 25,
  },
  TABOSHI: {
    symbol: "TABOSHI",
    name: "TABOSHI",
    emoji: "🍃",
    contractAddress: "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f",
    weight: 25,
  },
  PATIENCE: {
    symbol: "PATIENCE",
    name: "PATIENCE",
    emoji: "🔺",
    contractAddress: "0x6D96f18F00B815B2109A3766E79F6A7aD7785624",
    weight: 25,
  },
  BUSHID0TOADZ7: {
    symbol: "BUSHID0TOADZ7",
    name: "BUSHID0TOADZ7",
    emoji: "🌀",
    contractAddress: "0x28736234cb2d7b305ce07157f6bc07daca08f3b7",
    weight: 25,
  },
} as const

export type ClaimToken = (typeof CLAIM_TOKENS)[keyof typeof CLAIM_TOKENS]
export type ClaimTokenSymbol = ClaimToken["symbol"]

const FALLBACK_PRICES: Record<string, number> = {
  TOBY: 0.000008,
  TABOSHI: 0.0013,
  PATIENCE: 0.0005,
  BUSHID0TOADZ7: 0.000015,
}

import { targetUsdForPoints } from "./claim-payout"
import { checkClaimCaps, claimPriceConfig, pickMostLiquidBasePair, resolveSafeClaimPrice, type DexPair } from "./claim-price-safety"
import { serviceRoleKey } from "./supabase-service-key"
export { targetUsdForPoints }

async function fetchDexPairs(address: string): Promise<DexPair[] | null> {
  const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${address}`, {
    headers: { Accept: "application/json" },
    next: { revalidate: 30 },
  })
  if (!res.ok) throw new Error(`DexScreener ${res.status}`)
  const data = await res.json()
  return Array.isArray(data?.pairs) ? data.pairs : null
}

async function loadRecentLiveClaims(symbol: string, sinceIso: string) {
  const { data, error } = await supabase
    .from("token_claims")
    .select("points_used, amount")
    .eq("token_symbol", symbol)
    .eq("is_live", true)
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false })
    .limit(7)
  if (error) throw error
  return data ?? []
}

export async function getCurrentTokenPrice(symbol: string): Promise<number> {
  const token = (CLAIM_TOKENS as Record<string, ClaimToken>)[symbol]
  if (!token) return FALLBACK_PRICES[symbol] || 0.000001
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${token.contractAddress}`, {
      headers: { Accept: "application/json" },
      // Prices only need to be roughly current for a payout estimate.
      next: { revalidate: 30 },
    })
    if (!res.ok) throw new Error("DexScreener fetch failed")
    const data = await res.json()
    // Display estimate only. Payouts use resolveSafeClaimPrice (no fallbacks).
    const best = pickMostLiquidBasePair(data.pairs, token.contractAddress, 0)
    if (best) return best.price
    return claimPriceConfig().fixedPrices[symbol] ?? FALLBACK_PRICES[symbol] ?? 0.000001
  } catch (error) {
    console.error("[v0] Price fetch error:", error)
    return FALLBACK_PRICES[symbol] || 0.000001
  }
}

const RPCS = [
  process.env.ALCHEMY_API_KEY ? `https://base-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}` : null,
  process.env.BASE_RPC_URL || null,
  process.env.BASE_RPC_URL_2 || null,
  "https://mainnet.base.org",
  "https://base.llamarpc.com",
  "https://1rpc.io/base",
].filter((u): u is string => !!u)

export async function rpcCall(method: string, params: any[]): Promise<any> {
  for (const rpcUrl of RPCS) {
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      })
      const json = await res.json()
      if (json.error) continue
      return json.result
    } catch {
      continue
    }
  }
  throw new Error("All RPCs failed")
}

export interface TokenStock {
  symbol: ClaimTokenSymbol
  contractAddress: string
  /** Wallet balance in whole tokens. null when every RPC failed to answer. */
  balance: number | null
  /** Whole tokens this claim would pay out. */
  needed: number
  priceUsd: number
  /** True only when the balance was READ and covers the payout. Unknown is not in stock. */
  inStock: boolean
  /** Set when the token is paused by the price safety checks or per-claim caps. */
  pausedReason?: string
  balanceUnknown: boolean
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Read one ERC-20 balance with retries. Public Base RPCs rate-limit bursts, and
 * an early version of this treated any failure as a ZERO balance -- which made
 * perfectly stocked tokens look empty and would have wrongly blocked claims.
 * A failed read must surface as "unknown", never as "empty".
 */
async function readBalanceWithRetry(contractAddress: string, data: string): Promise<bigint | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const hex = await rpcCall("eth_call", [{ to: contractAddress, data }, "latest"])
      if (typeof hex === "string" && hex.startsWith("0x") && hex.length > 2) return BigInt(hex)
    } catch {
      // fall through to retry
    }
    await sleep(250 * (attempt + 1))
  }
  return null
}

/**
 * For a given point total, work out how many of each token the claim would
 * pay out and whether the distribution wallet can cover it. A 5% margin is kept
 * so a price move between preflight and payout can't flip a token from in-stock
 * to out-of-stock mid-claim.
 *
 * Balance reads run SEQUENTIALLY on purpose: four parallel eth_calls is exactly
 * the burst that trips public RPC rate limits.
 */
export async function getDistributionStock(points: number): Promise<TokenStock[]> {
  const distributionWallet = process.env.DISTRIBUTION_WALLET_ADDRESS
  if (!distributionWallet) throw new Error("DISTRIBUTION_WALLET_ADDRESS not configured")

  const iface = new ethers.Interface(["function balanceOf(address account) view returns (uint256)"])
  const balanceOfData = iface.encodeFunctionData("balanceOf", [distributionWallet])

  const tokens = Object.values(CLAIM_TOKENS)
  const cfg = claimPriceConfig()
  // Prices come from DexScreener (separate host, no shared rate limit) so those
  // can safely run in parallel. A token without a SAFE price is paused, never
  // priced from a stale fallback.
  const prices = await Promise.all(tokens.map((t) => resolveSafeClaimPrice(t.symbol, t.contractAddress, cfg, {
    fetchPairs: fetchDexPairs,
    loadRecentClaims: loadRecentLiveClaims,
    usdForPoints: (p) => targetUsdForPoints(t.symbol, p),
  })))

  const results: TokenStock[] = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    const safe = prices[i]
    const usd = targetUsdForPoints(token.symbol, points)
    if (!safe.ok) {
      console.warn(`[claim-price] ${token.symbol} paused: ${safe.reason}`)
      results.push({ symbol: token.symbol, contractAddress: token.contractAddress, balance: null, needed: 0, priceUsd: 0, balanceUnknown: true, inStock: false, pausedReason: safe.reason })
      continue
    }
    const price = safe.price
    const needed = usd / price
    const caps = checkClaimCaps(token.symbol, usd, needed, cfg)
    if (!caps.ok) {
      console.warn(`[claim-price] ${token.symbol} over cap: ${caps.reason}`)
      results.push({ symbol: token.symbol, contractAddress: token.contractAddress, balance: null, needed, priceUsd: price, balanceUnknown: true, inStock: false, pausedReason: caps.reason })
      continue
    }
    const raw = await readBalanceWithRetry(token.contractAddress, balanceOfData)
    const balance = raw === null ? null : Number(ethers.formatUnits(raw, 18))
    const SAFETY_MARGIN = 1.05
    results.push({
      symbol: token.symbol,
      contractAddress: token.contractAddress,
      balance,
      needed,
      priceUsd: price,
      balanceUnknown: balance === null,
      inStock: balance !== null && balance >= needed * SAFETY_MARGIN,
    })
  }
  return results
}

/** Weighted random draw restricted to tokens the wallet can actually pay out. */
export function selectClaimToken(inStock: TokenStock[]): ClaimToken | null {
  const candidates = inStock
    .filter((s) => s.inStock)
    .map((s) => (CLAIM_TOKENS as Record<string, ClaimToken>)[s.symbol])
    .filter(Boolean)
  if (candidates.length === 0) return null
  const totalWeight = candidates.reduce((sum, t) => sum + t.weight, 0)
  let random = Math.random() * totalWeight
  for (const token of candidates) {
    random -= token.weight
    if (random <= 0) return token
  }
  return candidates[candidates.length - 1]
}

export interface EligibilityResult {
  ok: boolean
  /** Human-readable reason shown to the user when not ok. */
  reason?: string
  /** HTTP status the route should respond with when not ok. */
  status?: number
}

export const MIN_ACCOUNT_AGE_MS = 5 * 60 * 1000
export const DAILY_CLAIM_LIMIT = 3
export const COOLDOWN_MS = 15 * 60 * 1000

/**
 * Every anti-spam rule the claim enforces, in one place. Any rule that fails
 * here would have failed AFTER the fee was paid in the old flow.
 */
export async function checkClaimEligibility(userFid: number, recipientAddress: string): Promise<EligibilityResult> {
  const { data: userProfile } = await supabase.from("user_profiles").select("created_at").eq("fid", userFid).single()

  if (userProfile) {
    const accountAge = Date.now() - new Date(userProfile.created_at).getTime()
    if (accountAge < MIN_ACCOUNT_AGE_MS) {
      const minutesLeft = Math.ceil((MIN_ACCOUNT_AGE_MS - accountAge) / 60000)
      return { ok: false, status: 429, reason: `New accounts must wait ${minutesLeft} minute(s) before claiming.` }
    }
  }

  const { data: dailyClaims } = await supabase
    .from("token_claims")
    .select("id")
    .eq("fid", userFid)
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())

  if (dailyClaims && dailyClaims.length >= DAILY_CLAIM_LIMIT) {
    return {
      ok: false,
      status: 429,
      reason: `Daily claim limit reached (${DAILY_CLAIM_LIMIT} per day). Try again tomorrow.`,
    }
  }

  const { data: recentClaims, error: recentErr } = await supabase
    .from("token_claims")
    .select("id, created_at")
    .eq("fid", userFid)
    .gte("created_at", new Date(Date.now() - COOLDOWN_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(1)

  if (!recentErr && recentClaims && recentClaims.length > 0) {
    const lastClaimTime = new Date(recentClaims[0].created_at).getTime()
    const minutesLeft = Math.ceil((lastClaimTime + COOLDOWN_MS - Date.now()) / 60000)
    return {
      ok: false,
      status: 429,
      reason: `Cooldown active. You can claim again in ${minutesLeft} minute${minutesLeft !== 1 ? "s" : ""}.`,
    }
  }

  const { data: recentWalletClaims } = await supabase
    .from("token_claims")
    .select("id, created_at")
    .eq("recipient_address", recipientAddress.toLowerCase())
    .gte("created_at", new Date(Date.now() - COOLDOWN_MS).toISOString())
    .limit(1)

  if (recentWalletClaims && recentWalletClaims.length > 0) {
    return { ok: false, status: 429, reason: "This wallet claimed recently. Wait 15 minutes between claims." }
  }

  return { ok: true }
}
