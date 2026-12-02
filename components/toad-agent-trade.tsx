"use client"
import Image from "next/image"

import { TokenLogo } from "@/components/token-logo"
import { TokenTrustBadge, TrustAcknowledge, SourceChips } from "@/components/token-trust-badge"
import { tokenTrust, needsAcknowledge, type TokenTrust, type Listing } from "@/lib/token-trust"
import { useListings, lk } from "@/lib/use-listings"
import { createContext, useContext, useEffect, useMemo, useState } from "react"
import useSWR from "swr"
import {
  ArrowDownUp,
  Loader2,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  ShieldCheck,
  ShieldAlert,
  TriangleAlert,
  ExternalLink,
  Check,
  Search,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import {
  buildCheckedSwap,
  fetchFreshWalletTokens,
  hasSigningProvider,
  isUserRejection,
  prepareSigner,
  sendSequential,
  waitForSwap,
  type BuildResponse,
  type UnsignedTx,
} from "@/lib/wallet-tx"
import { impactLevel, typedConfirmOk } from "@/lib/swap-limits"
import { HighImpactConfirm, RequoteNotice } from "@/components/agent/swap-safety"
import { TobyworldAdvisory } from "@/components/agent/tobyworld-advisory"
import type { WalletToken } from "@/app/api/wallet/tokens/route"

const NATIVE_ETH = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE"

export type TradeToken = {
  symbol: string
  name: string
  address: string
  decimals: number
  logo: string | null
  verified: boolean
  risk?: { riskLevel?: string | null; warnings?: string[] | null; suspicious?: boolean }
  balance?: string
  balanceUSD?: number
  source: "wallet" | "curated" | "search"
}

// Always-available pairs. Anything else comes from the wallet scan or live search.
const CURATED: TradeToken[] = [
  { symbol: "ETH", name: "Ethereum", address: NATIVE_ETH, decimals: 18, logo: "https://assets.coingecko.com/coins/images/279/small/ethereum.png", verified: true, source: "curated" },
  { symbol: "USDC", name: "USD Coin", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, logo: "https://assets.coingecko.com/coins/images/6319/small/usdc.png", verified: true, source: "curated" },
  { symbol: "TOBY", name: "Toby", address: "0xb8d98a102b0079b69ffbc760c8d857a31653e56e", decimals: 18, logo: "/tokens/toby.png", verified: true, source: "curated" },
  { symbol: "TABOSHI", name: "Taboshi", address: "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f", decimals: 18, logo: "/tokens/taboshi-leaf.png", verified: true, source: "curated" },
  { symbol: "PATIENCE", name: "Patience", address: "0x6D96f18F00B815B2109A3766E79F6A7aD7785624", decimals: 18, logo: "/tokens/patience-triangle.png", verified: true, source: "curated" },
  { symbol: "WETH", name: "Wrapped ETH", address: "0x4200000000000000000000000000000000000006", decimals: 18, logo: "https://assets.coingecko.com/coins/images/2518/small/weth.png", verified: true, source: "curated" },
  { symbol: "DEGEN", name: "Degen", address: "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed", decimals: 18, logo: null, verified: true, source: "curated" },
  { symbol: "BRETT", name: "Brett", address: "0x532f27101965dd16442E59d40670FaF5eBB142E4", decimals: 18, logo: null, verified: true, source: "curated" },
  { symbol: "TOSHI", name: "Toshi", address: "0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4", decimals: 18, logo: null, verified: true, source: "curated" },
  { symbol: "AERO", name: "Aerodrome", address: "0x940181a94A35A4569E4529A3CDfB74e38FD98631", decimals: 18, logo: null, verified: true, source: "curated" },
  { symbol: "cbETH", name: "Coinbase ETH", address: "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22", decimals: 18, logo: "https://assets.coingecko.com/coins/images/27008/small/cbeth.png", verified: true, source: "curated" },
]

const SLIPPAGE_OPTIONS = [50, 100, 300] as const

const fetcher = (url: string) => fetch(url).then((r) => r.json())
const sameAddr = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

type Quote = {
  routeSummary: unknown
  sell: { symbol: string; amount: string; usd: number; amountRaw?: string }
  buy: { symbol: string; amount: string; usd: number; amountRaw?: string }
  priceImpactPct: number | null
  priceImpactSource?: "router" | "spot" | null
  gasUsd: number
  rate: string
  hops: number
  feeBps: number
  feeAmount: string
  warnings: string[]
  sellTrust?: TokenTrust
  buyTrust?: TokenTrust
}

const ListingsCtx = createContext<Record<string, Listing>>({})
const trustWith = (m: Record<string, Listing>, t: TradeToken) =>
  tokenTrust({ address: t.address, symbol: t.symbol, listing: lk(m, t.address), ...t.risk })
function useTrustFor() {
  const m = useContext(ListingsCtx)
  return (t: TradeToken) => trustWith(m, t)
}

type Phase = "idle" | "building" | "requote" | "approving" | "signing" | "pending" | "done" | "submitted" | "error"

interface ToadAgentTradeProps {
  walletAddress: string | null
}

export function ToadAgentTrade({ walletAddress }: ToadAgentTradeProps) {
  const { sdk } = useFarcasterSDK()
  const [fromToken, setFromToken] = useState<TradeToken>(CURATED[0])
  const [toToken, setToToken] = useState<TradeToken>(CURATED[2])
  const [fromAmount, setFromAmount] = useState("")
  const [quote, setQuote] = useState<Quote | null>(null)
  const [isQuoting, setIsQuoting] = useState(false)
  const [slippageBps, setSlippageBps] = useState<(typeof SLIPPAGE_OPTIONS)[number]>(100)
  const [openPicker, setOpenPicker] = useState<"from" | "to" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>("idle")
  const [txHash, setTxHash] = useState<string | null>(null)
  const [canSign, setCanSign] = useState<boolean | null>(null)
  const [riskAck, setRiskAck] = useState(false)
  const [typed, setTyped] = useState("")
  const [requote, setRequote] = useState<{ build: BuildResponse; worseBps: number } | null>(null)
  // Router-enforced floor from the last build (replaces the estimate once known).
  const [routerMin, setRouterMin] = useState<string | null>(null)
  useEffect(() => {
    setRouterMin(null)
    setRequote(null)
    setTyped("")
  }, [fromAmount, fromToken.address, toToken.address, slippageBps])
  // A new pair needs a fresh acknowledgement.
  useEffect(() => setRiskAck(false), [fromToken.address, toToken.address])

  useEffect(() => {
    let alive = true
    hasSigningProvider(sdk).then((ok) => alive && setCanSign(ok))
    return () => {
      alive = false
    }
  }, [sdk])

  const { data: priceData } = useSWR("/api/market-data?symbols=ETH&marketData=false", fetcher, {
    refreshInterval: 30_000,
  })

  const { data: walletData, mutate: refreshWallet } = useSWR<{ tokens?: WalletToken[] }>(
    walletAddress ? `/api/wallet/tokens?address=${walletAddress}` : null,
    fetcher,
    { refreshInterval: 60_000, revalidateOnFocus: false },
  )

  // Wallet holdings first (with balances), then curated pairs the wallet doesn't hold.
  const tokenList = useMemo<TradeToken[]>(() => {
    const held: TradeToken[] = (walletData?.tokens ?? [])
      .filter((t) => !t.suspicious && (t.price !== null || t.verified))
      .map((t) => ({
        symbol: t.symbol,
        name: t.name,
        address: t.isNative ? NATIVE_ETH : t.address,
        decimals: t.decimals,
        logo: t.logo ?? CURATED.find((c) => sameAddr(c.address, t.address))?.logo ?? null,
        verified: t.verified,
        risk: { suspicious: t.suspicious },
        balance: t.balance,
        balanceUSD: t.balanceUSD,
        source: "wallet",
      }))
    const extra = CURATED.filter((c) => !held.some((h) => sameAddr(h.address, c.address)))
    return [...held, ...extra]
  }, [walletData])

  const balanceOf = (t: TradeToken) => tokenList.find((x) => sameAddr(x.address, t.address))

  // Quote on every change (debounced). Routes come from KyberSwap and are executable.
  useEffect(() => {
    if (!fromAmount || Number(fromAmount) <= 0) {
      setQuote(null)
      setError(null)
      return
    }
    let cancelled = false
    const run = async () => {
      setIsQuoting(true)
      setError(null)
      try {
        const params = new URLSearchParams({
          sellToken: fromToken.address,
          buyToken: toToken.address,
          amount: fromAmount,
        })
        const res = await fetch(`/api/swap/route-quote?${params}`)
        const j = await res.json()
        if (cancelled) return
        if (!res.ok || j.error || !j.quote) {
          setQuote(null)
          setError(j.error ?? "No route found for this pair.")
        } else {
          setQuote(j.quote)
        }
      } catch {
        if (!cancelled) {
          setQuote(null)
          setError("Could not fetch a quote.")
        }
      } finally {
        if (!cancelled) setIsQuoting(false)
      }
    }
    const t = setTimeout(run, 450)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [fromAmount, fromToken.address, toToken.address])

  const flip = () => {
    setFromToken(toToken)
    setToToken(fromToken)
    setFromAmount(quote ? quote.buy.amount : "")
    setPhase("idle")
    setTxHash(null)
  }

  const pick = (side: "from" | "to", t: TradeToken) => {
    if (side === "from") {
      if (sameAddr(t.address, toToken.address)) setToToken(fromToken)
      setFromToken(t)
    } else {
      if (sameAddr(t.address, fromToken.address)) setFromToken(toToken)
      setToToken(t)
    }
    setOpenPicker(null)
    setPhase("idle")
    setTxHash(null)
  }

  // Chain-verified rescans: once right away, again after the indexer catches up
  // (so a newly bought token gets its price and logo).
  const rescanWallet = () => {
    if (!walletAddress) return
    const pull = () =>
      refreshWallet(fetchFreshWalletTokens<{ tokens?: WalletToken[] }>(walletAddress), { revalidate: false })
    pull()
    setTimeout(pull, 12_000)
  }

  const signTxs = async (txs: UnsignedTx[]) => {
    if (!walletAddress) return
    const provider = await prepareSigner(sdk, walletAddress)
    const hash = await sendSequential(provider, walletAddress, txs, (p) => setPhase(p))
    setTxHash(hash)
    setPhase("pending")

    const outcome = await waitForSwap(hash)
    if (outcome === "reverted") {
      setError("The swap reverted on-chain. No tokens were exchanged.")
      setPhase("error")
      rescanWallet()
      return
    }
    // "timeout" means the tx is still propagating, not that it failed.
    setPhase(outcome === "confirmed" ? "done" : "submitted")
    setFromAmount("")
    setQuote(null)
    setTyped("")
    rescanWallet()
  }

  const guarded = async (fn: () => Promise<void>) => {
    setError(null)
    try {
      await fn()
    } catch (e: any) {
      if (isUserRejection(e)) {
        setPhase("idle")
        return
      }
      setError(e?.message ?? "Trade failed.")
      setPhase("error")
    }
  }

  // Build, check (pinned router, exact approval, ≤1% worse than shown), then sign.
  const handleTrade = () =>
    guarded(async () => {
      if (!walletAddress || !quote) return
      setTxHash(null)
      setPhase("building")
      await prepareSigner(sdk, walletAddress)
      const checked = await buildCheckedSwap({
        wallet: walletAddress,
        sellToken: fromToken.address,
        buyToken: toToken.address,
        amount: fromAmount,
        slippageBps,
        shownOutRaw: quote.buy.amountRaw ?? null,
        sellAmountRaw: quote.sell.amountRaw ?? null,
      })
      setRouterMin(checked.build.minAmountOutFormatted)
      if (checked.kind === "requote") {
        setRequote({ build: checked.build, worseBps: checked.worseBps })
        setPhase("requote")
        return
      }
      await signTxs(checked.build.txs)
    })

  const acceptRequote = () => {
    if (!requote || !quote) return
    const b = requote.build
    const newImpact = b.fresh?.priceImpactPct ?? quote.priceImpactPct
    setQuote({
      ...quote,
      buy: {
        ...quote.buy,
        amount: b.amountOutFormatted ?? b.fresh?.buyAmount ?? quote.buy.amount,
        amountRaw: b.amountOut,
        usd: b.fresh?.buyUsd ?? quote.buy.usd,
      },
      priceImpactPct: newImpact,
      warnings: b.fresh?.warnings ?? quote.warnings,
    })
    setRequote(null)
    // Crossing the high-impact line still needs the typed confirmation first.
    if (impactLevel(newImpact) === "severe" && !typedConfirmOk(typed)) {
      setPhase("idle")
      return
    }
    guarded(() => signTxs(b.txs))
  }

  const impact = quote?.priceImpactPct ?? null
  const level = impactLevel(impact)
  const impactSevere = level === "severe"
  const impactWarn = level === "warn" || level === "unknown"
  const needTyped = impactSevere && !typedConfirmOk(typed)
  // Estimate until the router builds; then the router's own enforced floor.
  const minReceived = quote ? Number(quote.buy.amount) * (1 - slippageBps / 10_000) : null
  const busy = phase === "building" || phase === "approving" || phase === "signing" || phase === "pending"
  const fromBal = balanceOf(fromToken)
  const listings = useListings([...tokenList.map((t) => t.address), fromToken.address, toToken.address])
  const tradeTrusts = [trustWith(listings, fromToken), trustWith(listings, toToken)]
  const mustAck = !!quote && needsAcknowledge(...tradeTrusts)
  const insufficient = !!fromBal?.balance && Number(fromAmount || 0) > Number(fromBal.balance)

  return (
    <ListingsCtx.Provider value={listings}>
    <div className="relative h-[440px]">
      {openPicker && (
        <TokenSheet
          side={openPicker}
          list={tokenList}
          onSelect={(t) => pick(openPicker, t)}
          onClose={() => setOpenPicker(null)}
        />
      )}
    <div className="h-full space-y-2.5 overflow-y-auto p-3">
      {priceData?.prices?.ETH && (
        <div className="flex items-center justify-between rounded-lg bg-[#001F3F]/50 px-2.5 py-1.5">
          <div className="flex items-center gap-1.5">
            <Image src={CURATED[0].logo!} alt="" width={16} height={16} unoptimized className="h-4 w-4" />
            <span className="text-xs font-medium text-white">ETH</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-white">
              ${priceData.prices.ETH.price.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
            <span
              className={`flex items-center text-[10px] ${
                priceData.prices.ETH.change24h >= 0 ? "text-[#e0b23a]" : "text-red-400"
              }`}
            >
              {priceData.prices.ETH.change24h >= 0 ? (
                <TrendingUp className="h-2.5 w-2.5" />
              ) : (
                <TrendingDown className="h-2.5 w-2.5" />
              )}
              {Math.abs(priceData.prices.ETH.change24h).toFixed(1)}%
            </span>
          </div>
        </div>
      )}

      {canSign === false && walletAddress && (
        <div className="flex gap-1.5 rounded-md border border-amber-500/30 bg-amber-950/30 px-2 py-1.5 text-[10px] leading-relaxed text-amber-300">
          <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0" />
          <span>Read-only view. Open this app inside your wallet, Base App, or Farcaster to sign trades.</span>
        </div>
      )}

      {/* You pay */}
      <div className="rounded-xl bg-[#001F3F] p-3">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-wide text-zinc-500">You pay</span>
          {fromBal?.balance && (
            <button
              onClick={() => setFromAmount(fromBal.balance!)}
              className="text-[10px] text-zinc-400 transition-colors hover:text-[#e0b23a]"
            >
              Bal: {formatBalance(fromBal.balance)}
              {fromBal.balanceUSD ? ` ($${fromBal.balanceUSD.toFixed(2)})` : ""} · Max
            </button>
          )}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <input
            type="number"
            inputMode="decimal"
            min="0"
            value={fromAmount}
            onChange={(e) => {
              setFromAmount(e.target.value)
              setPhase("idle")
              setTxHash(null)
            }}
            placeholder="0.0"
            className="min-w-0 flex-1 bg-transparent text-xl font-medium text-white outline-none placeholder-zinc-600"
          />
          <TokenTrigger token={fromToken} onOpen={() => setOpenPicker("from")} />
        </div>
        {insufficient && <p className="mt-1 text-[10px] text-red-400">Exceeds your {fromToken.symbol} balance.</p>}
      </div>

      <div className="relative z-10 -my-1 flex justify-center">
        <button
          onClick={flip}
          aria-label="Flip pair"
          className="flex h-8 w-8 items-center justify-center rounded-lg border-2 border-[#e0b23a]/20 bg-[#0b2d57] transition-colors hover:bg-[#e0b23a]/15"
        >
          <ArrowDownUp className="h-3.5 w-3.5 text-white" />
        </button>
      </div>

      {/* You receive */}
      <div className="rounded-xl bg-[#001F3F] p-3">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-wide text-zinc-500">You receive</span>
          {isQuoting && <Loader2 className="h-2.5 w-2.5 animate-spin text-zinc-500" />}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <input
            type="text"
            value={quote ? Number(quote.buy.amount).toLocaleString(undefined, { maximumFractionDigits: 6 }) : ""}
            readOnly
            placeholder="0.0"
            className="min-w-0 flex-1 bg-transparent text-xl font-medium text-white outline-none placeholder-zinc-600"
          />
          <TokenTrigger token={toToken} onOpen={() => setOpenPicker("to")} />
        </div>
        {quote && quote.buy.usd > 0 && <p className="mt-1 text-[10px] text-zinc-500">≈ ${quote.buy.usd.toFixed(2)}</p>}
      </div>

      {/* Quote details */}
      {quote && (
        <div className="rounded-lg bg-[#001F3F]/50 px-2.5 py-2">
          <dl className="space-y-1 text-[11px]">
            <Row label="Rate" value={`1 ${quote.sell.symbol} = ${formatRate(quote.rate)} ${quote.buy.symbol}`} />
            <Row
              label={quote.priceImpactSource === "spot" ? "Price impact (vs spot)" : "Price impact"}
              value={impact !== null ? `${impact.toFixed(2)}%` : "unknown"}
              tone={impactSevere ? "bad" : impactWarn ? "warn" : "ok"}
            />
            <Row
              label={routerMin ? "Min. received (router)" : "Min. received (est.)"}
              value={
                routerMin
                  ? `${Number(routerMin).toLocaleString(undefined, { maximumFractionDigits: 6 })} ${quote.buy.symbol}`
                  : minReceived !== null
                    ? `≈ ${minReceived.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${quote.buy.symbol}`
                    : "—"
              }
            />
            <Row label="Network fee" value={`~$${quote.gasUsd.toFixed(4)}`} />
            {quote.feeBps > 0 && (
              <Row label={`Platform fee (${quote.feeBps / 100}%)`} value={`${quote.feeAmount} ${quote.sell.symbol}`} />
            )}
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-500">Max slippage</dt>
              <dd className="flex rounded bg-[#001126] p-0.5">
                {SLIPPAGE_OPTIONS.map((bps) => (
                  <button
                    key={bps}
                    onClick={() => setSlippageBps(bps)}
                    className={`rounded px-1.5 py-px font-mono text-[10px] ${
                      slippageBps === bps ? "bg-[#e0b23a] font-semibold text-[#001F3F]" : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    {bps / 100}%
                  </button>
                ))}
              </dd>
            </div>
          </dl>
          {quote.warnings.length > 0 && (
            <ul className="mt-2 space-y-1 border-t border-amber-500/20 pt-2">
              {quote.warnings.map((w) => (
                <li key={w} className="flex gap-1.5 text-[10px] leading-relaxed text-amber-300/90">
                  <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <div className="flex gap-1.5 rounded-lg border border-red-900/50 bg-red-900/20 px-2 py-1.5">
          <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-red-400" />
          <p className="text-[10px] leading-relaxed text-red-400">{error}</p>
        </div>
      )}

      {(phase === "done" || phase === "submitted") && txHash ? (
        <div className="flex items-center justify-between rounded-xl border border-[#e0b23a]/40 bg-[#e0b23a]/10 px-3 py-2.5">
          <span className="flex items-center gap-1.5 text-xs font-medium text-[#e0b23a]">
            {phase === "done" ? <Check className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
            {phase === "done" ? "Swap landed" : "Submitted, waiting for Base"}
          </span>
          <a
            href={`https://basescan.org/tx/${txHash}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-[11px] text-zinc-400 underline-offset-2 hover:text-[#e0b23a] hover:underline"
          >
            BaseScan <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      ) : (
        <>
        {phase === "requote" && requote && quote ? (
          <RequoteNotice
            symbol={quote.buy.symbol}
            shownAmount={Number(quote.buy.amount).toLocaleString(undefined, { maximumFractionDigits: 6 })}
            newAmount={Number(requote.build.amountOutFormatted ?? requote.build.fresh?.buyAmount ?? 0).toLocaleString(undefined, { maximumFractionDigits: 6 })}
            minAmount={requote.build.minAmountOutFormatted ? Number(requote.build.minAmountOutFormatted).toLocaleString(undefined, { maximumFractionDigits: 6 }) : null}
            worseBps={requote.worseBps}
            impactPct={requote.build.fresh?.priceImpactPct ?? null}
            onAccept={acceptRequote}
            onCancel={() => {
              setRequote(null)
              setPhase("idle")
            }}
          />
        ) : (
        <>
        {mustAck && !busy && (
          <TrustAcknowledge trusts={tradeTrusts} checked={riskAck} onChange={setRiskAck} />
        )}
        {quote && impactSevere && !busy && <HighImpactConfirm impactPct={impact} value={typed} onChange={setTyped} />}
        <TobyworldAdvisory buyAddress={toToken.address} />
        <Button
          onClick={handleTrade}
          disabled={(mustAck && !riskAck) || needTyped || !walletAddress || !quote || busy || !fromAmount || insufficient || canSign === false}
          className={`w-full rounded-xl py-3 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
            impactSevere ? "bg-red-600 text-white hover:bg-red-500" : "bg-[#e0b23a] text-[#001F3F] hover:bg-[#f0c75a]"
          }`}
        >
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {!walletAddress
            ? "Connect wallet"
            : !fromAmount
              ? "Enter amount"
              : insufficient
                ? "Insufficient balance"
                : isQuoting && !quote
                  ? "Getting quote..."
                  : !quote
                    ? "No route"
                    : phase === "building"
                      ? "Checking route..."
                      : phase === "approving"
                        ? "Approve in wallet..."
                        : phase === "signing"
                          ? "Confirm in wallet..."
                          : phase === "pending"
                            ? "Landing on Base..."
                            : impactSevere
                              ? "Swap anyway"
                              : "Swap"}
        </Button>
        </>
        )}
        </>
      )}

      <p className="text-center text-[10px] text-zinc-600">
        Routed by KyberSwap on Base · You sign in your own wallet · Not financial advice
      </p>
    </div>
    </div>
    </ListingsCtx.Provider>
  )
}

function TokenTrigger({ token, onOpen }: { token: TradeToken; onOpen: () => void }) {
  const trustFor = useTrustFor()
  return (
    <button
      onClick={onOpen}
      className="flex flex-shrink-0 items-center gap-1.5 rounded-lg bg-[#0b2d57] px-2 py-1.5 transition-colors hover:bg-[#e0b23a]/15"
    >
      <TokenLogo address={token.address} logo={token.logo} symbol={token.symbol} size={16} />
      <span className="max-w-[72px] truncate text-xs font-medium text-white">{token.symbol}</span>
      <TokenTrustBadge trust={trustFor(token)} compact />
      <ChevronDown className="h-3 w-3 text-zinc-400" />
    </button>
  )
}

/** Full-panel token sheet: the agent panel is too short for a floating dropdown. */
function TokenSheet({
  side,
  list,
  onSelect,
  onClose,
}: {
  side: "from" | "to"
  list: TradeToken[]
  onSelect: (t: TradeToken) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState("")
  const q = search.trim()
  const local = list.filter(
    (t) =>
      !q ||
      t.symbol.toLowerCase().includes(q.toLowerCase()) ||
      t.name.toLowerCase().includes(q.toLowerCase()) ||
      sameAddr(t.address, q),
  )
  // Live search once the local list runs thin, so any Base token is tradeable.
  // Always hit live search for 2+ chars so any Base token (incl. Zora coins) shows up.
  const shouldSearch = q.length >= 2
  const { data: remote, isLoading: searching } = useSWR<{ tokens?: any[] }>(
    shouldSearch ? `/api/tokens/search?q=${encodeURIComponent(q)}&limit=8` : null,
    fetcher,
    { dedupingInterval: 5_000 },
  )
  const remoteTokens: TradeToken[] = (remote?.tokens ?? [])
    .filter((r) => !local.some((l) => sameAddr(l.address, r.address)))
    .map((r) => ({
      symbol: r.symbol,
      name: r.name,
      address: r.address,
      decimals: r.decimals,
      logo: r.imageUrl ?? null,
      verified: !!r.isCurated,
      risk: { riskLevel: r.riskLevel, warnings: r.warnings },
      source: "search" as const,
    }))

  const parent = useContext(ListingsCtx)
  const searchListings = useListings(remoteTokens.map((t) => t.address))
  const merged = useMemo(() => ({ ...parent, ...searchListings }), [parent, searchListings])

  const held = local.filter((t) => t.source === "wallet")
  const others = local.filter((t) => t.source !== "wallet")

  return (
    <ListingsCtx.Provider value={merged}>
    <div className="absolute inset-0 z-20 flex flex-col bg-[#001126]">
      <div className="flex items-center justify-between border-b border-[#e0b23a]/20 px-3 py-2">
        <span className="text-xs font-medium text-white">{side === "from" ? "You pay" : "You receive"}</span>
        <button onClick={onClose} aria-label="Close token list" className="rounded p-1 text-zinc-400 hover:text-white">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex items-center gap-1.5 border-b border-[#e0b23a]/20 px-3 py-2">
        <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
        <input
          type="text"
          placeholder="Search symbol, name or paste 0x address"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full bg-transparent text-xs text-white outline-none placeholder-zinc-500"
          autoFocus
        />
        {searching && <Loader2 className="h-3 w-3 animate-spin text-zinc-500" />}
      </div>
      <div className="flex-1 overflow-y-auto py-1">
        {held.length > 0 && <SheetLabel>In your wallet</SheetLabel>}
        {held.map((t) => (
          <SheetRow key={`w-${t.address}`} t={t} onSelect={onSelect} />
        ))}
        {others.length > 0 && <SheetLabel>Popular on Base</SheetLabel>}
        {others.map((t) => (
          <SheetRow key={`c-${t.address}`} t={t} onSelect={onSelect} />
        ))}
        {remoteTokens.length > 0 && <SheetLabel>Live search</SheetLabel>}
        {remoteTokens.map((t) => (
          <SheetRow key={`s-${t.address}`} t={t} onSelect={onSelect} />
        ))}
        {local.length === 0 && remoteTokens.length === 0 && !searching && (
          <p className="px-3 py-6 text-center text-[11px] text-zinc-500">
            {q.length < 2 ? "Type to search" : "No Base token found"}
          </p>
        )}
      </div>
    </div>
    </ListingsCtx.Provider>
  )
}

function SheetLabel({ children }: { children: React.ReactNode }) {
  return <p className="px-3 pb-1 pt-2 text-[10px] uppercase tracking-wide text-zinc-500">{children}</p>
}

function SheetRow({ t, onSelect }: { t: TradeToken; onSelect: (t: TradeToken) => void }) {
  const trustFor = useTrustFor()
  const trust = trustFor(t)
  return (
    <button
      onClick={() => onSelect(t)}
      className="flex w-full items-center gap-2 px-3 py-1.5 transition-colors hover:bg-[#001F3F]"
    >
      <TokenLogo address={t.address} logo={t.logo} symbol={t.symbol} size={24} />
      <div className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-1 text-xs text-white">
          <span className="truncate">{t.symbol}</span>
          <TokenTrustBadge trust={trust} />
        </span>
        <span className="block truncate text-[10px] text-zinc-500">{t.name}</span>
        {trust.listing && <SourceChips listing={trust.listing} />}
      </div>
      {t.balance && Number(t.balance) > 0 && (
        <div className="shrink-0 text-right">
          <span className="block text-[11px] text-zinc-200">{formatBalance(t.balance)}</span>
          {!!t.balanceUSD && <span className="block text-[9px] text-zinc-500">${t.balanceUSD.toFixed(2)}</span>}
        </div>
      )}
    </button>
  )
}

function formatBalance(balance: string) {
  const n = Number(balance)
  if (!Number.isFinite(n)) return balance
  if (n >= 1_000_000) return n.toLocaleString(undefined, { notation: "compact", maximumFractionDigits: 2 })
  if (n >= 1) return n.toLocaleString(undefined, { maximumFractionDigits: 3 })
  return n.toLocaleString(undefined, { maximumSignificantDigits: 3 })
}

function formatRate(rate: string) {
  const n = Number(rate)
  if (!Number.isFinite(n) || n === 0) return rate
  if (n >= 1_000_000) return n.toLocaleString(undefined, { notation: "compact", maximumFractionDigits: 2 })
  if (n >= 1) return n.toLocaleString(undefined, { maximumFractionDigits: 4 })
  return n.toLocaleString(undefined, { maximumSignificantDigits: 4 })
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
