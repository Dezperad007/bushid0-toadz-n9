"use client"

import { useMemo, useState } from "react"
import Image from "next/image"
import { Loader2, TriangleAlert } from "lucide-react"
import { SwapConfirmCard, type SwapConfirmData } from "@/components/agent/swap-confirm-card"
import { TokenLogo } from "@/components/token-logo"
import { BASE_TOKENS } from "@/lib/base-tokens"
import {
  CLAIM_TRADE_SLIPPAGE_BPS,
  CLAIM_TRADE_SOURCE,
  CLAIM_TRADE_TARGETS,
  assessClaimTradeQuote,
  claimSellAmount,
  claimTradeTargetLabel,
  shouldOfferClaimTrade,
  type ClaimTradeTarget,
} from "@/lib/claim-trade-offer"
import { formatTokenAmount, formatUsd } from "@/lib/token-visuals"

type Quote = {
  sell: SwapConfirmData["sell"]
  buy: SwapConfirmData["buy"]
  priceImpactPct: number | null
  priceImpactSource?: "router" | "spot" | null
  impactLevel?: SwapConfirmData["impactLevel"]
  gasUsd: number
  rate: string
  hops: number
  feeBps: number
  feeAmount: string
  warnings: string[]
  requiresConfirmation: boolean
  sellTrust?: SwapConfirmData["sellTrust"]
  buyTrust?: SwapConfirmData["buyTrust"]
  sellSecurity?: SwapConfirmData["sellSecurity"]
  buySecurity?: SwapConfirmData["buySecurity"]
}

type Step = "offer" | "quoting" | "quote" | "confirm" | "kept"

type Props = {
  symbol: string
  amount: number
  usdValue: number
  live?: boolean
  wallet?: string | null
  recipientAddress?: string | null
}

const TARGET_META: Record<ClaimTradeTarget, { address: string }> = {
  TOBY: { address: BASE_TOKENS.TOBY.address },
  TABOSHI: { address: BASE_TOKENS.TABOSHI.address },
  PATIENCE: { address: BASE_TOKENS.PATIENCE.address },
}

function fmtUsd(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return "—"
  if (n < 0.01) return `$${n.toFixed(4)}`
  return `$${n.toFixed(3)}`
}

/**
 * After a BUSHID0TOADZ7 claim, toad agent∅07 offers an optional transform into
 * TOBY, TABOSHI, or PATIENCE. Quotes are shown first; the swap only happens
 * after the user confirms and signs in their own wallet.
 */
export function ClaimTradeSuggestion({ symbol, amount, usdValue, live = true, wallet, recipientAddress }: Props) {
  const [step, setStep] = useState<Step>("offer")
  const [target, setTarget] = useState<ClaimTradeTarget | null>(null)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [error, setError] = useState<string | null>(null)

  const offer = shouldOfferClaimTrade({ symbol, tokens: amount, live })
  const connected = (wallet || "").trim()
  const recipient = (recipientAddress || "").trim()
  const walletMismatch =
    !!connected && !!recipient && connected.toLowerCase() !== recipient.toLowerCase()
  // Preview claims carry a sample recipient; live trades sign with the connected wallet.
  const signer = walletMismatch ? "" : connected || recipient
  const sellAmount = claimSellAmount(amount)

  const advice = useMemo(() => {
    if (!quote) return null
    return assessClaimTradeQuote({
      sellUsd: quote.sell.usd,
      buyUsd: quote.buy.usd,
      gasUsd: quote.gasUsd,
      priceImpactPct: quote.priceImpactPct,
      claimUsd: usdValue,
    })
  }, [quote, usdValue])

  if (!offer) return null

  const pick = async (next: ClaimTradeTarget) => {
    setTarget(next)
    setQuote(null)
    setError(null)
    setStep("quoting")
    try {
      const params = new URLSearchParams({
        sellToken: CLAIM_TRADE_SOURCE,
        buyToken: next,
        amount: sellAmount,
      })
      const res = await fetch(`/api/swap/route-quote?${params}`)
      const json = await res.json()
      if (!res.ok || json.error || !json.quote) {
        setError(json.error ?? "No route found for this pair right now.")
        setStep("quote")
        return
      }
      setQuote(json.quote as Quote)
      setStep("quote")
    } catch {
      setError("Could not fetch a live quote. Keeping the token is the quieter path.")
      setStep("quote")
    }
  }

  const confirmData: SwapConfirmData | null =
    quote && target && signer
      ? {
          action: "swapConfirm",
          sell: quote.sell,
          buy: quote.buy,
          priceImpactPct: quote.priceImpactPct,
          priceImpactSource: quote.priceImpactSource,
          impactLevel: quote.impactLevel,
          gasUsd: quote.gasUsd,
          rate: quote.rate,
          hops: quote.hops,
          feeBps: quote.feeBps,
          feeAmount: quote.feeAmount,
          slippageBps: CLAIM_TRADE_SLIPPAGE_BPS,
          warnings: quote.warnings,
          requiresConfirmation: quote.requiresConfirmation,
          wallet: signer,
          sellTrust: quote.sellTrust,
          buyTrust: quote.buyTrust,
          sellSecurity: quote.sellSecurity,
          buySecurity: quote.buySecurity,
        }
      : null

  return (
    <div
      data-testid="claim-trade-suggestion"
      className="mt-4 rounded-lg border border-[#e0b23a]/30 bg-[#000d1a]/70 px-3 py-3 text-left"
    >
      <div className="flex items-start gap-2.5">
        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full ring-1 ring-[#e0b23a]/50">
          <Image src="/images/toad-agent-007-avatar.jpg" alt="Toad Agent 007" fill sizes="36px" className="object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-serif text-[11px] uppercase tracking-[0.16em] text-[#e0b23a]">toad agent∅07</p>
          {step === "kept" ? (
            <p className="mt-1 text-xs leading-relaxed text-blue-50" data-testid="claim-trade-kept">
              Kept. Your {formatTokenAmount(amount)} {CLAIM_TRADE_SOURCE} stays in the Toad Agent wallet.
            </p>
          ) : (
            <p className="mt-1 text-xs leading-relaxed text-blue-50">
              The runes paid {formatTokenAmount(amount)} {CLAIM_TRADE_SOURCE} ({formatUsd(usdValue)}). This community coin
              has thin liquidity. Transform this drip into a Tobyworld element, or keep it.
            </p>
          )}
        </div>
      </div>

      {step === "offer" && (
        <div className="mt-3 grid grid-cols-2 gap-2" data-testid="claim-trade-choices">
          {CLAIM_TRADE_TARGETS.map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => void pick(sym)}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-[#e0b23a]/35 bg-[#06224a] px-2 py-2 text-xs font-semibold text-[#ffe9a8] hover:bg-[#0a2d5e]"
            >
              <TokenLogo address={TARGET_META[sym].address} symbol={sym} size={18} />
              {claimTradeTargetLabel(sym)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setStep("kept")}
            className="col-span-2 flex min-h-11 items-center justify-center rounded-md border border-white/10 bg-transparent px-2 py-2 text-xs font-medium text-blue-200 hover:bg-white/5"
          >
            Keep it
          </button>
        </div>
      )}

      {step === "quoting" && (
        <div className="mt-3 flex items-center gap-2 text-xs text-zinc-400" data-testid="claim-trade-quoting">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#e0b23a]" />
          Reading the live route for {target}…
        </div>
      )}

      {step === "quote" && (
        <div className="mt-3 space-y-2" data-testid="claim-trade-quote">
          {error || !quote ? (
            <p className="flex gap-1.5 text-[11px] leading-relaxed text-amber-300">
              <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                {error ?? "No live quote is available."} Keeping {CLAIM_TRADE_SOURCE} is the quieter path.
              </span>
            </p>
          ) : (
            <>
              <div className="rounded-md border border-[#e0b23a]/20 bg-[#001126]/80 px-2.5 py-2">
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#e0b23a]/80">You would receive</p>
                <p className="mt-1 font-mono text-base font-semibold text-[#e0b23a]">
                  {quote.buy.amount} {quote.buy.symbol}
                </p>
                <p className="text-[11px] text-zinc-400">
                  about {fmtUsd(quote.buy.usd)} after the route, from {quote.sell.amount} {quote.sell.symbol} (
                  {fmtUsd(quote.sell.usd)})
                </p>
                <dl className="mt-2 space-y-1 text-[11px] text-zinc-400">
                  <div className="flex justify-between gap-2">
                    <dt>Price impact</dt>
                    <dd className="font-mono text-zinc-200">
                      {quote.priceImpactPct !== null ? `${quote.priceImpactPct.toFixed(2)}%` : "unknown"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>Network fee</dt>
                    <dd className="font-mono text-zinc-200">~{fmtUsd(quote.gasUsd)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>Max slippage</dt>
                    <dd className="font-mono text-zinc-200">{(CLAIM_TRADE_SLIPPAGE_BPS / 100).toFixed(2)}%</dd>
                  </div>
                </dl>
              </div>

              {advice?.keepSuggested && (
                <div className="rounded-md border border-amber-500/30 bg-amber-950/25 px-2.5 py-2" data-testid="claim-trade-keep-advice">
                  <p className="text-[11px] font-semibold text-amber-200">This trade would lose too much. Keeping it is wiser.</p>
                  <ul className="mt-1 space-y-1">
                    {advice.reasons.map((reason) => (
                      <li key={reason} className="text-[11px] leading-relaxed text-amber-200/90">
                        {reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {quote.warnings.length > 0 && (
                <ul className="space-y-1">
                  {quote.warnings.slice(0, 3).map((w) => (
                    <li key={w} className="text-[11px] leading-relaxed text-amber-300/90">
                      {w}
                    </li>
                  ))}
                </ul>
              )}

              {walletMismatch && (
                <p className="text-[11px] text-amber-300">
                  This drip went to a different wallet than the one connected. Switch to that Toad Agent wallet to trade it.
                </p>
              )}
              {!signer && !walletMismatch && (
                <p className="text-[11px] text-amber-300">Connect the Toad Agent wallet to review and sign this trade.</p>
              )}
            </>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setStep("offer")
                setQuote(null)
                setError(null)
                setTarget(null)
              }}
              className="min-h-11 rounded-md border border-white/10 px-2 py-2 text-xs text-blue-200 hover:bg-white/5"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep("kept")}
              className="min-h-11 rounded-md border border-[#e0b23a]/30 px-2 py-2 text-xs text-[#ffe9a8] hover:bg-[#e0b23a]/10"
            >
              Keep it
            </button>
          </div>

          {quote && signer && (
            <button
              type="button"
              onClick={() => setStep("confirm")}
              className="flex min-h-11 w-full items-center justify-center rounded-md bg-[#e0b23a] px-2 py-2 text-xs font-semibold text-[#001F3F] hover:bg-[#f0c75a]"
            >
              {advice?.keepSuggested ? "Review trade anyway" : "Review trade"}
            </button>
          )}
        </div>
      )}

      {step === "confirm" && confirmData && (
        <div className="mt-3" data-testid="claim-trade-confirm">
          <p className="mb-2 text-[11px] leading-relaxed text-zinc-400">
            Nothing moves until you confirm and sign in your own wallet. This is not financial advice.
          </p>
          <SwapConfirmCard data={confirmData} />
          <button
            type="button"
            onClick={() => setStep("quote")}
            className="mt-2 min-h-11 w-full rounded-md border border-white/10 px-2 py-2 text-xs text-blue-200 hover:bg-white/5"
          >
            Back to quote
          </button>
        </div>
      )}

      {step !== "kept" && step !== "offer" && (
        <p className="mt-2 text-center text-[10px] text-zinc-500">Optional. The toad never trades this drip on its own.</p>
      )}
    </div>
  )
}
