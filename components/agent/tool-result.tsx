"use client"

import { Loader2, TriangleAlert } from "lucide-react"
import { SwapConfirmCard, type SwapConfirmData } from "./swap-confirm-card"
import {
  QuoteCard,
  TokenListCard,
  TokenDetailCard,
  PortfolioCard,
  GasCard,
  NftVaultCard,
  LeaderboardCard,
  LoreCard,
} from "./agent-cards"

/** Human labels for the "consulting the pond" pending state. */
const PENDING_LABEL: Record<string, string> = {
  executeSwap: "Charting a route",
  quoteSwap: "Fetching a quote",
  simulateSwap: "Running the numbers",
  searchBaseToken: "Searching Base",
  searchToken: "Searching Base",
  getTokenDetails: "Reading the market",
  getTrendingTokens: "Scanning volume",
  checkTokenSafety: "Testing the waters",
  getPortfolioBreakdown: "Counting your lily pads",
  getWalletBalances: "Counting your lily pads",
  getGasStatus: "Checking the current",
  explainTransaction: "Decoding the ripples",
  getMyNfts: "Opening the vault",
  getLeaderboard: "Unrolling the leaderboard",
  getDailyLore: "Reading the ancient scrolls",
  searchLore: "Searching the archive",
  getRiddleHint: "Asking the riddle keeper",
  explainToken: "Reading the token's scroll",
  getPortfolioSummary: "Counting your lily pads",
  getMyStats: "Counting your deeds",
  getTransactionHistory: "Reading the transaction scrolls",
  getEcosystemStats: "Surveying the three runes",
  getTokenPrice: "Consulting the oracle",
  getMultiplePrices: "Consulting the oracle",
}

/**
 * Renders a single tool invocation. Tools that have a bespoke card get one;
 * everything else stays invisible so the model's prose carries the answer.
 */
export function ToolResult({ part }: { part: any }) {
  // AI SDK 6 encodes tool parts as `tool-<name>` with a `state` field.
  const name: string = part.type?.startsWith("tool-") ? part.type.slice(5) : part.toolName ?? ""
  const state: string = part.state ?? ""

  if (state === "input-streaming" || state === "input-available") {
    return (
      <div className="mt-2 flex items-center gap-2 rounded-lg border border-[#e0b23a]/20 bg-[#001126]/60 px-3 py-2">
        <Loader2 className="h-3 w-3 animate-spin text-[#e0b23a]" />
        <span className="text-[11px] text-zinc-400">{PENDING_LABEL[name] ?? "Consulting the pond"}…</span>
      </div>
    )
  }

  if (state !== "output-available") return null

  const out = part.output
  if (!out || typeof out !== "object") return null

  // Tool-level errors are surfaced inline; the model also explains them.
  if (out.error) {
    return (
      <div className="mt-2 flex gap-1.5 rounded-lg border border-amber-500/25 bg-amber-950/20 px-3 py-2">
        <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
        <span className="text-[11px] leading-relaxed text-amber-300/90">{String(out.error)}</span>
      </div>
    )
  }

  // The swap confirm card is the only interactive surface.
  if (out.action === "swapConfirm") {
    return <SwapConfirmCard data={out as SwapConfirmData} />
  }

  switch (name) {
    case "quoteSwap":
    case "simulateSwap":
      return out.buy && out.sell ? <QuoteCard data={out} /> : null
    case "searchBaseToken":
    case "searchToken":
      return <TokenListCard data={out} title="Search results" />
    case "getTrendingTokens":
      return <TokenListCard data={out} title="Trending on Base" />
    case "getTokenDetails":
    case "checkTokenSafety":
      return <TokenDetailCard data={out} />
    case "getPortfolioBreakdown":
    case "getPortfolioSummary":
      return <PortfolioCard data={out} />
    case "getGasStatus":
      return <GasCard data={out} />
    case "getMyNfts":
      return <NftVaultCard data={out} />
    case "getLeaderboard":
      return <LeaderboardCard data={out} />
    case "getDailyLore":
      return <LoreCard data={out} />
    default:
      return null
  }
}
