"use client"

import { useState } from "react"
import { ArrowDown, Loader2, ShieldAlert, TriangleAlert, ExternalLink, Check, Route } from "lucide-react"
import { TokenTrustBadge, TrustAcknowledge } from "@/components/token-trust-badge"
import { needsAcknowledge, type TokenTrust } from "@/lib/token-trust"
import { WARN_SLIPPAGE_BPS, impactLevel, typedConfirmOk, type ImpactLevel } from "@/lib/swap-limits"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import {
  buildCheckedSwap,
  isUserRejection,
  prepareSigner,
  sendSequential,
  waitForSwap,
  type BuildResponse,
  type UnsignedTx,
} from "@/lib/wallet-tx"
import { parseUnits } from "@/lib/base-tokens"
import { claimSwapShare, type ClaimSwapShare } from "@/lib/claim-swap-share"
import { HighImpactConfirm, RequoteNotice, ScanIcon, securitySummary } from "./swap-safety"
import { TobyworldAdvisory } from "./tobyworld-advisory"

type Side = { symbol: string; amount: string; usd: number; address: string; decimals: number; amountRaw?: string }
type Sec = { honeypot?: boolean; warnings?: string[]; sellTaxPct?: number | null; buyTaxPct?: number | null } | null

export type SwapConfirmData = {
  action: "swapConfirm"
  sell: Side
  buy: Side
  priceImpactPct: number | null
  priceImpactSource?: "router" | "spot" | null
  impactLevel?: ImpactLevel
  gasUsd: number
  rate: string
  hops: number
  feeBps: number
  feeAmount: string
  slippageBps: number
  warnings: string[]
  requiresConfirmation: boolean
  wallet: string
  sellTrust?: TokenTrust
  buyTrust?: TokenTrust
  sellSecurity?: Sec
  buySecurity?: Sec
}

type Phase = "idle" | "building" | "requote" | "approving" | "signing" | "pending" | "done" | "error" | "cancelled"
type Requote = { build: BuildResponse; worseBps: number }

/**
 * Inline swap confirmation card.
 *
 * The server only ever returns unsigned calldata; the user signs in their own
 * wallet here. No private key is involved on either side. Before signing, the
 * calldata is checked (pinned router, exact approval) and compared with the
 * numbers on this card; a worse fresh route is re-shown instead of signed.
 */
export function SwapConfirmCard({
  data,
  presentation = "default",
  claimMarkedUsd,
  onConfirmed,
}: {
  data: SwapConfirmData
  /** Claim-trade confirmation: same signing rails, quieter layout for the user's own community coin. */
  presentation?: "default" | "claim"
  /** Claim payout USD for this drip. Shown beside the live-market sell value in the claim flow. */
  claimMarkedUsd?: number
  /** Called only by the claim flow to update what its share card displays. */
  onConfirmed?: (result: ClaimSwapShare) => void
}) {
  const { sdk } = useFarcasterSDK()
  const [phase, setPhase] = useState<Phase>("idle")
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)
  const [typed, setTyped] = useState("")
  const [requote, setRequote] = useState<Requote | null>(null)
  // What the card currently shows: starts as the agent's quote, replaced by an accepted re-quote.
  const [shown, setShown] = useState<{ amount: string; amountRaw?: string; impact: number | null; min: string | null }>({
    amount: data.buy.amount,
    amountRaw: data.buy.amountRaw,
    impact: data.priceImpactPct,
    min: null,
  })

  const claimFlow = presentation === "claim"
  const trusts = [data.sellTrust, data.buyTrust].filter(Boolean) as TokenTrust[]
  // Claim flow already showed the live amounts. Listing badges stay on Trade/chat swaps.
  const mustAck = !claimFlow && needsAcknowledge(...trusts)
  const [ack, setAck] = useState(false)
  const impact = shown.impact
  const level = impactLevel(impact)
  const severe = level === "severe"
  const needTyped = severe && !typedConfirmOk(typed)
  const scanSide = data.buySecurity !== undefined ? data.buySecurity : undefined
  const scan = securitySummary(scanSide)
  const unsafeScan = Boolean(
    data.sellSecurity?.honeypot ||
      data.buySecurity?.honeypot ||
      (data.sellSecurity?.sellTaxPct ?? 0) >= 10 ||
      (data.buySecurity?.buyTaxPct ?? 0) >= 10,
  )
  const usdDp = claimFlow ? 3 : 2

  async function sign(txs: UnsignedTx[], build: BuildResponse) {
    const provider = await prepareSigner(sdk, data.wallet)
    const hash = await sendSequential(provider, data.wallet, txs, (p) => setPhase(p))
    setTxHash(hash)
    setPhase("pending")
    // Only a mined receipt with status 0x0 is a revert; "timeout" means the tx
    // is still propagating and is treated as submitted.
    const outcome = await waitForSwap(hash)
    if (outcome === "reverted") {
      setError("The swap reverted on-chain. No tokens were exchanged.")
      setPhase("error")
      return
    }
    if (onConfirmed) {
      const notify = async () => {
        try {
          const result = await claimSwapShare(provider, hash, data.wallet, data.buy, build)
          if (result) onConfirmed(result)
        } catch (e) {
          console.error("Could not update the claim share card:", e)
        }
      }
      if (outcome === "confirmed") {
        await notify()
      } else {
        // Do not present an unconfirmed swap as completed; update sharing if it lands later.
        void waitForSwap(hash, { intervalMs: 2000, maxPolls: 60 }).then((later) => {
          if (later === "confirmed") return notify()
        }).catch(() => {})
      }
    }
    setPhase("done")
  }

  async function run(fn: () => Promise<void>) {
    setError(null)
    try {
      await fn()
    } catch (e: any) {
      if (isUserRejection(e)) {
        setPhase("cancelled")
        return
      }
      console.error("[v0] agent swap error:", e)
      setError(e?.message ?? "Something went wrong.")
      setPhase("error")
    }
  }

  const handleConfirm = () =>
    run(async () => {
      setPhase("building")
      // Chain + account guards run BEFORE we build, so a wrong network or a
      // different unlocked account can never sign this route.
      await prepareSigner(sdk, data.wallet)
      const checked = await buildCheckedSwap({
        wallet: data.wallet,
        sellToken: data.sell.address,
        buyToken: data.buy.address,
        amount: data.sell.amount,
        slippageBps: data.slippageBps,
        shownOutRaw: shown.amountRaw ?? rawFrom(shown.amount, data.buy.decimals),
        sellAmountRaw: data.sell.amountRaw ?? null,
      })
      if (checked.kind === "requote") {
        setRequote({ build: checked.build, worseBps: checked.worseBps })
        setPhase("requote")
        return
      }
      setShown((s) => ({ ...s, min: checked.build.minAmountOutFormatted }))
      await sign(checked.build.txs, checked.build)
    })

  const acceptRequote = () => {
    if (!requote) return
    const b = requote.build
    const newImpact = b.fresh?.priceImpactPct ?? shown.impact
    setShown({ amount: b.amountOutFormatted ?? b.fresh?.buyAmount ?? shown.amount, amountRaw: b.amountOut, impact: newImpact, min: b.minAmountOutFormatted })
    setRequote(null)
    // A re-quote that crosses the high-impact line needs the typed confirmation first.
    if (impactLevel(newImpact) === "severe" && !typedConfirmOk(typed)) {
      setPhase("idle")
      return
    }
    run(() => sign(b.txs, b))
  }

  const busy = phase === "building" || phase === "approving" || phase === "signing" || phase === "pending"

  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-[#e0b23a]/30 bg-gradient-to-b from-[#00264d] to-[#001126] shadow-lg shadow-black/40">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#e0b23a]/20 bg-[#e0b23a]/10 px-3 py-2">
        <span className="font-serif text-[11px] uppercase tracking-[0.18em] text-[#e0b23a]">Seal the Trade</span>
        {data.hops > 0 && (
          <span className="flex items-center gap-1 text-[10px] text-zinc-500">
            <Route className="h-3 w-3" />
            {data.hops} hop{data.hops === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {/* Amounts */}
      <div className="px-3 py-3">
        <div className="font-mono text-base text-zinc-100">{data.sell.amount}</div>
        <div className="mt-0.5 flex items-center gap-2">
          <span className="text-sm font-semibold text-zinc-400">{data.sell.symbol}</span>
          {!claimFlow && <TokenTrustBadge trust={data.sellTrust} compact />}
        </div>
        {claimFlow ? (
          <div className="mt-0.5 space-y-0.5 text-[11px] text-zinc-500">
            {typeof claimMarkedUsd === "number" && claimMarkedUsd > 0 && (
              <div>Claim mark ${claimMarkedUsd.toFixed(3)}</div>
            )}
            {data.sell.usd > 0 && <div>Live market ${data.sell.usd.toFixed(usdDp)}</div>}
          </div>
        ) : (
          data.sell.usd > 0 && <div className="mt-0.5 text-[11px] text-zinc-500">${data.sell.usd.toFixed(usdDp)}</div>
        )}

        <div className="my-2 flex items-center gap-2">
          <div className="h-px flex-1 bg-[#e0b23a]/15" />
          <ArrowDown className="h-3.5 w-3.5 text-[#e0b23a]" />
          <div className="h-px flex-1 bg-[#e0b23a]/15" />
        </div>

        <div className="font-mono text-lg font-semibold text-[#e0b23a]">{shown.amount}</div>
        <div className="mt-0.5 flex items-center gap-2">
          <span className="text-sm font-semibold text-zinc-300">{data.buy.symbol}</span>
          {!claimFlow && <TokenTrustBadge trust={data.buyTrust} compact />}
        </div>
        {data.buy.usd > 0 && (
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {claimFlow ? `Live quote $${data.buy.usd.toFixed(usdDp)}` : `$${data.buy.usd.toFixed(usdDp)}`}
          </div>
        )}
      </div>

      {/* Details */}
      <dl className="space-y-1.5 border-t border-[#e0b23a]/20 px-3 py-2.5 text-[11px]">
        <Row label="Rate" value={`1 ${data.sell.symbol} = ${data.rate} ${data.buy.symbol}`} />
        <Row
          label={data.priceImpactSource === "spot" ? "Price impact (vs spot)" : "Price impact"}
          value={impact !== null ? `${impact.toFixed(2)}%` : "unknown"}
          tone={severe ? "bad" : level === "warn" || level === "unknown" ? "warn" : "ok"}
        />
        {shown.min && <Row label="Min. received (router)" value={`${shown.min} ${data.buy.symbol}`} />}
        <Row label="Network fee" value={`~$${data.gasUsd.toFixed(4)}`} />
        <Row
          label="Max slippage"
          value={`${(data.slippageBps / 100).toFixed(2)}%${data.slippageBps > WARN_SLIPPAGE_BPS ? " (high)" : ""}`}
          tone={data.slippageBps > WARN_SLIPPAGE_BPS ? "warn" : "ok"}
        />
        {scanSide !== undefined && (!claimFlow || unsafeScan || scan.tone === "bad") && (
          <div className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1 text-zinc-500">
              <ScanIcon tone={scan.tone} /> Contract scan
            </dt>
            <dd className={`truncate font-mono ${scan.tone === "bad" ? "text-red-400" : scan.tone === "warn" ? "text-amber-400" : "text-zinc-300"}`}>
              {scan.text}
            </dd>
          </div>
        )}
        {data.feeBps > 0 && (
          <Row label={`Platform fee (${data.feeBps / 100}%)`} value={`${data.feeAmount} ${data.sell.symbol}`} />
        )}
      </dl>

      {/* Warnings */}
      {!claimFlow && data.warnings.length > 0 && (
        <ul className="space-y-1.5 border-t border-amber-500/20 bg-amber-950/20 px-3 py-2.5">
          {data.warnings.map((w) => (
            <li key={w} className="flex gap-1.5 text-[11px] leading-relaxed text-amber-300/90">
              <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}
      {claimFlow && unsafeScan && (
        <p className="border-t border-amber-500/20 bg-amber-950/20 px-3 py-2.5 text-[11px] leading-relaxed text-amber-200">
          A contract scan flagged this route. Keep the token unless you have checked it yourself.
        </p>
      )}

      {/* Action / status */}
      <div className="border-t border-[#e0b23a]/20 px-3 py-2.5">
        {phase === "done" ? (
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[#e0b23a]">
              <Check className="h-4 w-4" />
              Swap submitted
            </span>
            {txHash && (
              <a
                href={`https://basescan.org/tx/${txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[11px] text-zinc-400 underline-offset-2 hover:text-[#e0b23a] hover:underline"
              >
                BaseScan
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        ) : phase === "cancelled" ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">Cancelled. Nothing was sent.</span>
            <button onClick={() => setPhase("idle")} className="text-[11px] text-[#e0b23a] hover:text-[#f0c75a]">
              Try again
            </button>
          </div>
        ) : phase === "requote" && requote ? (
          <RequoteNotice
            symbol={data.buy.symbol}
            shownAmount={shown.amount}
            newAmount={requote.build.amountOutFormatted ?? requote.build.fresh?.buyAmount ?? "?"}
            minAmount={requote.build.minAmountOutFormatted}
            worseBps={requote.worseBps}
            impactPct={requote.build.fresh?.priceImpactPct ?? null}
            onAccept={acceptRequote}
            onCancel={() => {
              setRequote(null)
              setPhase("cancelled")
            }}
          />
        ) : (
          <>
            {mustAck && phase === "idle" && (
              <div className="mb-2">
                <TrustAcknowledge trusts={trusts} checked={ack} onChange={setAck} />
              </div>
            )}
            {severe && !busy && (
              <div className="mb-2">
                <HighImpactConfirm impactPct={impact} value={typed} onChange={setTyped} />
              </div>
            )}
            {!claimFlow && <TobyworldAdvisory buyAddress={data.buy.address} className="mb-2" />}
            <button
              onClick={handleConfirm}
              disabled={busy || (mustAck && !ack) || needTyped || (claimFlow && unsafeScan)}
              className={`flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${
                severe
                  ? "bg-red-600 text-white hover:bg-red-500 disabled:bg-red-900/60 disabled:text-red-200/60"
                  : "bg-[#e0b23a] text-[#001F3F] hover:bg-[#f0c75a] disabled:bg-[#e0b23a]/40"
              }`}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {phase === "idle" && (severe ? "Swap anyway" : claimFlow ? "Confirm trade" : "Confirm swap")}
              {phase === "building" && "Checking route..."}
              {phase === "approving" && "Approve in wallet..."}
              {phase === "signing" && "Confirm in wallet..."}
              {phase === "pending" && "Landing on Base..."}
              {phase === "error" && "Retry"}
            </button>

            {error && (
              <p className="mt-2 flex gap-1.5 text-[11px] leading-relaxed text-red-400">
                <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{error}</span>
              </p>
            )}

            <p className="mt-2 text-center text-[10px] text-zinc-500">You sign in your own wallet. Not financial advice.</p>
          </>
        )}
      </div>
    </div>
  )
}

function rawFrom(amount: string, decimals: number): string | null {
  try {
    return parseUnits(amount.replace(/,/g, ""), decimals).toString()
  } catch {
    return null
  }
}

function Row({ label, value, tone = "ok" }: { label: string; value: string; tone?: "ok" | "warn" | "bad" }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd
        className={`truncate font-mono ${
          tone === "bad" ? "text-red-400" : tone === "warn" ? "text-amber-400" : "text-zinc-300"
        }`}
      >
        {value}
      </dd>
    </div>
  )
}
