"use client"

import { useState } from "react"
import { ArrowDown, Loader2, ShieldAlert, TriangleAlert, ExternalLink, Check, Route } from "lucide-react"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"

export type SwapConfirmData = {
  action: "swapConfirm"
  sell: { symbol: string; amount: string; usd: number; address: string; decimals: number }
  buy: { symbol: string; amount: string; usd: number; address: string; decimals: number }
  priceImpactPct: number | null
  gasUsd: number
  rate: string
  hops: number
  feeBps: number
  feeAmount: string
  slippageBps: number
  warnings: string[]
  requiresConfirmation: boolean
  wallet: string
}

type Phase = "idle" | "building" | "approving" | "signing" | "pending" | "done" | "error" | "cancelled"

/**
 * Inline swap confirmation card.
 *
 * The server only ever returns unsigned calldata; the user signs in their own
 * wallet here. No private key is involved on either side.
 */
export function SwapConfirmCard({ data }: { data: SwapConfirmData }) {
  const { sdk } = useFarcasterSDK()
  const [phase, setPhase] = useState<Phase>("idle")
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)

  const impact = data.priceImpactPct
  const impactSevere = impact !== null && impact <= -10
  const impactWarn = impact !== null && impact <= -3 && !impactSevere

  async function getProvider() {
    if (sdk?.wallet?.getEthereumProvider) {
      try {
        return await sdk.wallet.getEthereumProvider()
      } catch {
        /* fall through to injected provider */
      }
    }
    if (typeof window !== "undefined" && (window as any).ethereum) return (window as any).ethereum
    return null
  }

  async function handleConfirm() {
    setError(null)
    setPhase("building")

    try {
      // Fetch fresh calldata at confirm time so the route can't go stale.
      const res = await fetch("/api/swap/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wallet: data.wallet,
          sellToken: data.sell.address,
          buyToken: data.buy.address,
          amount: data.sell.amount,
          slippageBps: data.slippageBps,
        }),
      })
      const build = await res.json()
      if (!res.ok || build.error) throw new Error(build.error || "Could not build the swap.")

      const txs: Array<{ to: string; data: string; value?: string; gas?: string }> = build.txs ?? []
      if (txs.length === 0) throw new Error("The router returned no transaction to sign.")

      const provider = await getProvider()
      if (!provider) throw new Error("No wallet provider found. Connect a wallet and try again.")

      // The API returns decimal strings; eth_sendTransaction needs hex quantities.
      const toHex = (v?: string) => {
        if (!v || v === "0") return "0x0"
        return v.startsWith("0x") ? v : `0x${BigInt(v).toString(16)}`
      }

      // `txs` is ordered: an optional ERC-20 approval, then the swap itself.
      let hash = ""
      for (let i = 0; i < txs.length; i++) {
        const tx = txs[i]
        const isApproval = build.needsApproval && i === 0
        setPhase(isApproval ? "approving" : "signing")

        hash = await provider.request({
          method: "eth_sendTransaction",
          params: [
            {
              from: data.wallet,
              to: tx.to,
              data: tx.data,
              value: toHex(tx.value),
              ...(tx.gas ? { gas: toHex(tx.gas) } : {}),
            },
          ],
        })

        // Give the approval a moment to land before the swap consumes it.
        if (isApproval) await new Promise((r) => setTimeout(r, 2500))
      }

      console.log("[v0] agent swap submitted:", hash)
      setTxHash(hash)
      setPhase("pending")

      // Poll for pre-confirmation (Base Flashblocks land in ~200ms).
      let polls = 0
      const timer = setInterval(async () => {
        polls++
        try {
          const s = await fetch(`/api/swap/status?hash=${hash}`)
          const sd = await s.json()
          if (sd.status === "preconfirmed" || sd.status === "confirmed") {
            clearInterval(timer)
            setPhase("done")
          } else if (sd.status === "failed" || sd.status === "reverted") {
            clearInterval(timer)
            setError("The swap reverted on-chain. No tokens were exchanged.")
            setPhase("error")
          }
        } catch {
          /* keep polling */
        }
        if (polls > 40) {
          clearInterval(timer)
          // Submitted but unconfirmed within our window — still a success path.
          setPhase("done")
        }
      }, 300)
    } catch (e: any) {
      const msg: string = e?.message ?? "Something went wrong."
      // User rejection is not an error worth shouting about.
      if (/reject|denied|cancell?ed|user refused/i.test(msg) || e?.code === 4001) {
        setPhase("cancelled")
        return
      }
      console.error("[v0] agent swap error:", e)
      setError(msg)
      setPhase("error")
    }
  }

  const busy = phase === "building" || phase === "approving" || phase === "signing" || phase === "pending"

  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-emerald-500/25 bg-gradient-to-b from-zinc-900 to-zinc-950 shadow-lg shadow-emerald-950/40">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-800 bg-emerald-950/30 px-3 py-2">
        <span className="font-serif text-[11px] uppercase tracking-[0.18em] text-emerald-400">
          Seal the Trade
        </span>
        {data.hops > 0 && (
          <span className="flex items-center gap-1 text-[10px] text-zinc-500">
            <Route className="h-3 w-3" />
            {data.hops} hop{data.hops === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {/* Amounts */}
      <div className="px-3 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-mono text-base text-zinc-100">{data.sell.amount}</span>
          <span className="shrink-0 text-sm font-semibold text-zinc-400">{data.sell.symbol}</span>
        </div>
        {data.sell.usd > 0 && (
          <div className="mt-0.5 text-[11px] text-zinc-600">${data.sell.usd.toFixed(2)}</div>
        )}

        <div className="my-2 flex items-center gap-2">
          <div className="h-px flex-1 bg-zinc-800" />
          <ArrowDown className="h-3.5 w-3.5 text-emerald-500" />
          <div className="h-px flex-1 bg-zinc-800" />
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-mono text-lg font-semibold text-emerald-400">
            {data.buy.amount}
          </span>
          <span className="shrink-0 text-sm font-semibold text-zinc-300">{data.buy.symbol}</span>
        </div>
        {data.buy.usd > 0 && (
          <div className="mt-0.5 text-[11px] text-zinc-600">${data.buy.usd.toFixed(2)}</div>
        )}
      </div>

      {/* Details */}
      <dl className="space-y-1.5 border-t border-zinc-800/70 px-3 py-2.5 text-[11px]">
        <Row label="Rate" value={`1 ${data.sell.symbol} = ${data.rate} ${data.buy.symbol}`} />
        <Row
          label="Price impact"
          value={impact !== null ? `${impact.toFixed(2)}%` : "unknown"}
          tone={impactSevere ? "bad" : impactWarn ? "warn" : "ok"}
        />
        <Row label="Network fee" value={`~$${data.gasUsd.toFixed(4)}`} />
        <Row label="Max slippage" value={`${(data.slippageBps / 100).toFixed(2)}%`} />
        {data.feeBps > 0 && (
          <Row
            label={`Platform fee (${data.feeBps / 100}%)`}
            value={`${data.feeAmount} ${data.sell.symbol}`}
          />
        )}
      </dl>

      {/* Warnings */}
      {data.warnings.length > 0 && (
        <ul className="space-y-1.5 border-t border-amber-500/20 bg-amber-950/20 px-3 py-2.5">
          {data.warnings.map((w) => (
            <li key={w} className="flex gap-1.5 text-[11px] leading-relaxed text-amber-300/90">
              <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}

      {/* Action / status */}
      <div className="border-t border-zinc-800 px-3 py-2.5">
        {phase === "done" ? (
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <Check className="h-4 w-4" />
              Swap submitted
            </span>
            {txHash && (
              <a
                href={`https://basescan.org/tx/${txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[11px] text-zinc-400 underline-offset-2 hover:text-emerald-400 hover:underline"
              >
                BaseScan
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        ) : phase === "cancelled" ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">Cancelled. Nothing was sent.</span>
            <button
              onClick={() => setPhase("idle")}
              className="text-[11px] text-emerald-400 hover:text-emerald-300"
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <button
              onClick={handleConfirm}
              disabled={busy}
              className={`flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${
                impactSevere
                  ? "bg-amber-600 text-white hover:bg-amber-500 disabled:bg-amber-900"
                  : "bg-emerald-600 text-white hover:bg-emerald-500 disabled:bg-emerald-900/60"
              }`}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {phase === "idle" && (impactSevere ? "Swap anyway" : "Confirm swap")}
              {phase === "building" && "Building route..."}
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

            <p className="mt-2 text-center text-[10px] text-zinc-600">
              You sign in your own wallet. Not financial advice.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function Row({
  label,
  value,
  tone = "ok",
}: {
  label: string
  value: string
  tone?: "ok" | "warn" | "bad"
}) {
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
