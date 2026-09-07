import { supabase } from "./database"

/**
 * Unified off-chain activity tracker.
 *
 * This is the single funnel for ALL high-frequency app analytics: AI agent
 * usage, swaps, transaction views, claims, game events, navigation, etc.
 * It writes to the `activity_events` table via the Supabase service-role client.
 *
 * Design notes:
 * - FIRE-AND-FORGET: logging must NEVER block or break a user-facing action.
 *   Every call is wrapped so a logging failure is swallowed (and surfaced only
 *   as a console warning). Callers should NOT await this in a way that affects
 *   their response, though awaiting is safe.
 * - HIGH-FREQUENCY events belong here (off-chain). On-chain milestones are a
 *   separate, periodic/batched concern handled elsewhere.
 */

export type ActivityCategory =
  | "agent" // AI toad agent usage
  | "swap" // swap quotes / prepared swaps / executed swaps
  | "claim" // token claims
  | "game" // SuperToby game events
  | "wallet" // wallet connect / balance / portfolio views
  | "navigation" // page / feature usage
  | "social" // shares, casts
  | "system" // misc / background

export interface ActivityEvent {
  category: ActivityCategory
  eventType: string
  fid?: number | null
  walletAddress?: string | null
  metadata?: Record<string, unknown>
}

/**
 * Log a single activity event. Never throws.
 */
export async function logActivity(event: ActivityEvent): Promise<void> {
  try {
    const row = {
      category: event.category,
      event_type: event.eventType,
      fid: event.fid ?? null,
      wallet_address: event.walletAddress ? event.walletAddress.toLowerCase() : null,
      metadata: event.metadata ?? {},
    }
    const { error } = await supabase.from("activity_events").insert([row])
    if (error) {
      console.warn("[v0] logActivity insert failed:", error.message)
    }
  } catch (err) {
    console.warn("[v0] logActivity threw:", err instanceof Error ? err.message : err)
  }
}

/**
 * Convenience helpers for the most common event shapes, so call sites stay tidy
 * and event_type strings stay consistent (no typos drifting across the app).
 */
export const track = {
  agentMessage: (
    fid: number | null,
    walletAddress: string | null,
    meta: { messageCount?: number; subscribed?: boolean } = {},
  ) => logActivity({ category: "agent", eventType: "agent_message", fid, walletAddress, metadata: meta }),

  agentToolCall: (
    fid: number | null,
    walletAddress: string | null,
    toolName: string,
    meta: Record<string, unknown> = {},
  ) =>
    logActivity({
      category: "agent",
      eventType: "agent_tool_call",
      fid,
      walletAddress,
      metadata: { toolName, ...meta },
    }),

  swapQuote: (
    fid: number | null,
    walletAddress: string | null,
    meta: { from?: string; to?: string; amount?: string | number; source?: string } = {},
  ) => logActivity({ category: "swap", eventType: "swap_quote", fid, walletAddress, metadata: meta }),

  swapPrepared: (
    fid: number | null,
    walletAddress: string | null,
    meta: { from?: string; to?: string; amountIn?: number; hasEnough?: boolean | null } = {},
  ) => logActivity({ category: "swap", eventType: "swap_prepared", fid, walletAddress, metadata: meta }),

  claim: (
    fid: number | null,
    walletAddress: string | null,
    meta: { tokenSymbol?: string; amount?: number; pointsUsed?: number; txHash?: string } = {},
  ) => logActivity({ category: "claim", eventType: "token_claimed", fid, walletAddress, metadata: meta }),

  /**
   * A claim that failed AFTER the user paid the fee. This is the "I paid and got
   * nothing" case users report; until now it was never persisted anywhere, so it
   * could not be diagnosed or reconciled after the fact.
   */
  claimFailedAfterFee: (
    fid: number | null,
    walletAddress: string | null,
    meta: { feeTxHash?: string | null; status: number; error: string; pointsPreserved?: boolean },
  ) => logActivity({ category: "claim", eventType: "claim_failed_after_fee", fid, walletAddress, metadata: meta }),

  walletView: (
    fid: number | null,
    walletAddress: string | null,
    eventType: "balances_viewed" | "portfolio_viewed" | "tx_history_viewed" | "gas_checked",
    meta: Record<string, unknown> = {},
  ) => logActivity({ category: "wallet", eventType, fid, walletAddress, metadata: meta }),
}
