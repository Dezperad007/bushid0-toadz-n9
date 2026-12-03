"use client"

import { TokenLogo } from "@/components/token-logo"
import { TokenTrustBadge, TrustAcknowledge } from "@/components/token-trust-badge"
import { tokenTrust, needsAcknowledge } from "@/lib/token-trust"
import { useListings, lk } from "@/lib/use-listings"
import { useEffect, useMemo, useState } from "react"
import useSWR from "swr"
import {
  Loader2,
  Check,
  Coins,
  Zap,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  TriangleAlert,
  ExternalLink,
  X,
  ChevronDown,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import {
  buildCheckedSwap,
  fetchFreshWalletTokens,
  hasSigningProvider,
  isUserRejection,
  prepareSigner,
  sendBatch,
  sendSequential,
  supportsBatchCalls,
  waitForBatch,
  waitForSwap,
  type UnsignedTx,
  type CheckedBuild,
} from "@/lib/wallet-tx"
import { impactLevel, typedConfirmOk } from "@/lib/swap-limits"
import { HighImpactConfirm } from "@/components/agent/swap-safety"
import { TobyworldAdvisory } from "@/components/agent/tobyworld-advisory"
import { AdvisoryInfoButton } from "@/components/agent/advisory-info-button"
import type { WalletToken } from "@/app/api/wallet/tokens/route"
import { BASE_TOKENS } from "@/lib/base-tokens"

const fetcher = (url: string) => fetch(url).then((r) => r.json())

const TARGETS = {
  USDC: { symbol: "USDC", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
  ETH: { symbol: "ETH", address: "ETH" },
  TOBY: { symbol: "TOBY", address: BASE_TOKENS.TOBY.address },
  TABOSHI: { symbol: "TABOSHI", address: BASE_TOKENS.TABOSHI.address },
  PATIENCE: { symbol: "PATIENCE", address: BASE_TOKENS.PATIENCE.address },
} as const

// Genuine @toadgod1017 line (lore_posts row 42). The account is suspended on X, so it is
// cited as an archived post instead of a link. No exact "dust → mountain" post exists.
const HEADER_QUOTE = {
  text: "no deed too small, no croak unheard.",
  citation: "archived post · 2025-07-27",
  postId: "1949468922270408877",
}
const MAX_ROWS = 400
type TargetKey = keyof typeof TARGETS

const THRESHOLDS = [5, 25, 100] as const

type QuoteInfo = {
  outAmount: string
  /** Raw output the user was shown; a fresh build >~1% below it is re-shown, not signed. */
  outRaw?: string
  sellRaw?: string
  outUsd: number
  priceImpactPct: number | null
  warnings: string[]
  /** Set when this row was re-quoted because the price moved (bps worse than before). */
  requotedBps?: number
}

type RowStatus =
  | { kind: "idle" }
  | { kind: "quoting" }
  | { kind: "quoted"; quote: QuoteInfo }
  | { kind: "no-route"; reason: string }
  | { kind: "building" }
  | { kind: "approving" }
  | { kind: "signing" }
  | { kind: "pending"; hash: string }
  | { kind: "done"; hash: string }
  | { kind: "failed"; reason: string }
  | { kind: "skipped" }

type Step = "pick" | "review" | "sweeping" | "summary"

interface ToadAgentArmySwapProps {
  walletAddress: string | null
}

export function ToadAgentArmySwap({ walletAddress }: ToadAgentArmySwapProps) {
  const { sdk } = useFarcasterSDK()
  const { data, error: fetchError, isLoading, mutate } = useSWR<{ tokens?: WalletToken[]; error?: string }>(
    walletAddress ? `/api/wallet/tokens?address=${walletAddress}` : null,
    fetcher,
    { refreshInterval: 60_000, revalidateOnFocus: false },
  )

  const [threshold, setThreshold] = useState<(typeof THRESHOLDS)[number]>(25)
  const [target, setTarget] = useState<TargetKey>("USDC")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [armyAck, setArmyAck] = useState(false)
  const [typed, setTyped] = useState("")
  const [status, setStatus] = useState<Record<string, RowStatus>>({})
  const [step, setStep] = useState<Step>("pick")
  const [showUnpriced, setShowUnpriced] = useState(false)
  const [showFlagged, setShowFlagged] = useState(false)
  const [banner, setBanner] = useState<string | null>(null)
  const [canSign, setCanSign] = useState<boolean | null>(null)
  const [canBatch, setCanBatch] = useState<boolean | null>(null)

  useEffect(() => {
    let alive = true
    hasSigningProvider(sdk).then((ok) => alive && setCanSign(ok))
    return () => {
      alive = false
    }
  }, [sdk])

  // Probe EIP-5792 once we know who is signing, so the review copy is honest
  // about whether this will be one signature or several.
  useEffect(() => {
    if (!walletAddress || canSign !== true) return
    let alive = true
    ;(async () => {
      const { getSigningProvider } = await import("@/lib/wallet-tx")
      const p = await getSigningProvider(sdk)
      const ok = p ? await supportsBatchCalls(p, walletAddress) : false
      if (alive) setCanBatch(ok)
    })()
    return () => {
      alive = false
    }
  }, [sdk, walletAddress, canSign])

  const tokens = useMemo(() => data?.tokens ?? [], [data])

  const { dust, unpriced, flagged } = useMemo(() => {
    const all = tokens.filter(
      (t) => !t.isNative && !t.isStable && !t.isEthLike && t.symbol.toUpperCase() !== target,
    )
    const candidates = all.filter((t) => !t.suspicious)
    return {
      dust: candidates.filter((t) => t.price !== null && t.balanceUSD < threshold),
      unpriced: candidates.filter((t) => t.price === null),
      // Flagged by the spam/scam check: never auto-selected, shown behind a toggle.
      flagged: all.filter((t) => t.suspicious),
    }
  }, [tokens, threshold, target])

  // Default-select priced dust, but never the curated ecosystem bags (TOBY, PATIENCE…).
  const dustKey = dust.map((t) => t.address).join(",")
  useEffect(() => {
    setSelected(new Set(dust.filter((t) => !t.verified).map((t) => t.address.toLowerCase())))
    setStatus({})
    setStep("pick")
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the address set, not the array identity
  }, [dustKey, threshold, target])

  const visible = [...dust, ...(showFlagged ? flagged : []), ...(showUnpriced ? unpriced : [])].slice(0, MAX_ROWS)
  const listings = useListings(visible.map((t) => t.address))
  const selectedTokens = visible.filter((t) => selected.has(t.address.toLowerCase()))
  const selectedTrusts = selectedTokens.map((t) =>
    tokenTrust({ address: t.address, listing: lk(listings, t.address), suspicious: t.suspicious, symbol: t.symbol }),
  )
  const riskyCount = selectedTrusts.filter((x) => needsAcknowledge(x)).length
  const flaggedSelected = selectedTrusts.filter((x) => x.tier === "danger").length
  const totalUsd = selectedTokens.reduce((s, t) => s + t.balanceUSD, 0)

  const toggle = (addr: string) => {
    if (step !== "pick") return
    const key = addr.toLowerCase()
    setSelected((prev) => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }

  const reset = () => {
    setArmyAck(false)
    setTyped("")
    setStatus({})
    setStep("pick")
    setBanner(null)
  }

  // Step 1: get a real route for every selected token; drop the ones with no market.
  const reviewSweep = async () => {
    if (!walletAddress || selectedTokens.length === 0) return
    setBanner(null)
    setStep("review")
    setStatus(Object.fromEntries(selectedTokens.map((t) => [t.address.toLowerCase(), { kind: "quoting" }])))

    const queue = [...selectedTokens]
    const worker = async () => {
      while (queue.length) {
        const t = queue.shift()!
        const key = t.address.toLowerCase()
        try {
          const res = await fetch("/api/swap/route-quote", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sellToken: t.address, buyToken: TARGETS[target].address, amount: t.balance }),
          })
          const j = await res.json()
          if (!res.ok || j.error || !j.quote) {
            setStatus((s) => ({ ...s, [key]: { kind: "no-route", reason: j.error ?? "No route" } }))
            setSelected((prev) => {
              const n = new Set(prev)
              n.delete(key)
              return n
            })
            continue
          }
          const q = j.quote
          setStatus((s) => ({
            ...s,
            [key]: {
              kind: "quoted",
              quote: {
                outAmount: String(q.buy?.amount ?? ""),
                outRaw: q.buy?.amountRaw ? String(q.buy.amountRaw) : undefined,
                sellRaw: q.sell?.amountRaw ? String(q.sell.amountRaw) : undefined,
                outUsd: Number(q.buy?.usd ?? 0),
                priceImpactPct: q.priceImpactPct ?? null,
                warnings: Array.isArray(q.warnings) ? q.warnings : [],
              },
            },
          }))
        } catch {
          setStatus((s) => ({ ...s, [key]: { kind: "no-route", reason: "Quote failed" } }))
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])
  }

  // Fresh calldata, checked against the pinned router and the amount this row showed.
  const buildFor = async (t: WalletToken): Promise<CheckedBuild> => {
    const st = status[t.address.toLowerCase()]
    const q = st?.kind === "quoted" ? st.quote : null
    return buildCheckedSwap({
      wallet: walletAddress!,
      sellToken: t.address,
      buyToken: TARGETS[target].address,
      amount: t.balance,
      slippageBps: 150,
      shownOutRaw: q?.outRaw ?? null,
      sellAmountRaw: q?.sellRaw ?? null,
    })
  }

  /** Put a row back to "quoted" with the router's new numbers instead of signing it. */
  const markRequoted = (t: WalletToken, checked: Extract<CheckedBuild, { kind: "requote" }>) => {
    const key = t.address.toLowerCase()
    const b = checked.build
    setStatus((s) => {
      const prev = s[key]?.kind === "quoted" ? (s[key] as Extract<RowStatus, { kind: "quoted" }>).quote : null
      return {
        ...s,
        [key]: {
          kind: "quoted",
          quote: {
            outAmount: b.amountOutFormatted ?? b.fresh?.buyAmount ?? prev?.outAmount ?? "",
            outRaw: b.amountOut,
            sellRaw: prev?.sellRaw,
            outUsd: b.fresh?.buyUsd ?? prev?.outUsd ?? 0,
            priceImpactPct: b.fresh?.priceImpactPct ?? prev?.priceImpactPct ?? null,
            warnings: b.fresh?.warnings ?? prev?.warnings ?? [],
            requotedBps: checked.worseBps,
          },
        },
      }
    })
  }

  // Step 2: sign. One wallet_sendCalls bundle when the wallet supports EIP-5792,
  // otherwise the sequential one-signature-per-swap path.
  const executeSweep = async () => {
    if (!walletAddress) return
    const plan = selectedTokens.filter((t) => status[t.address.toLowerCase()]?.kind === "quoted")
    if (plan.length === 0) return

    setStep("sweeping")
    setBanner(null)

    let provider
    try {
      provider = await prepareSigner(sdk, walletAddress)
    } catch (e: any) {
      setBanner(e?.message ?? "Wallet is not ready.")
      setStep("review")
      return
    }

    const batchable = canBatch ?? (await supportsBatchCalls(provider, walletAddress))

    if (batchable) {
      // Build every swap first so a single stale route can't poison the bundle.
      const bundle: UnsignedTx[] = []
      const included: WalletToken[] = []
      setStatus((s) => ({
        ...s,
        ...Object.fromEntries(plan.map((t) => [t.address.toLowerCase(), { kind: "building" as const }])),
      }))
      const requoted: WalletToken[] = []
      await Promise.all(
        plan.map(async (t) => {
          const key = t.address.toLowerCase()
          try {
            const checked = await buildFor(t)
            if (checked.kind === "requote") {
              markRequoted(t, checked)
              requoted.push(t)
              return
            }
            bundle.push(...checked.build.txs)
            included.push(t)
          } catch (e: any) {
            setStatus((s) => ({ ...s, [key]: { kind: "failed", reason: e?.message ?? "Build failed" } }))
          }
        }),
      )

      // Price moved on some rows: sign nothing, re-show the review with the new numbers.
      if (requoted.length > 0) {
        // Rows that built fine go back to their (unchanged) quoted state from before this attempt.
        setStatus((s) => ({
          ...s,
          ...Object.fromEntries(included.map((t) => [t.address.toLowerCase(), status[t.address.toLowerCase()] ?? { kind: "idle" as const }])),
        }))
        setBanner(
          `The price moved on ${requoted.length} token${requoted.length === 1 ? "" : "s"} (more than 1% worse). Nothing was signed. Review the new amounts and sweep again.`,
        )
        setStep("review")
        return
      }

      if (included.length === 0) {
        setBanner("None of the selected tokens could be built into a swap right now.")
        setStep("review")
        return
      }

      const keys = included.map((t) => t.address.toLowerCase())
      const mark = (st: RowStatus) => setStatus((s) => ({ ...s, ...Object.fromEntries(keys.map((k) => [k, st])) }))

      try {
        mark({ kind: "signing" })
        const id = await sendBatch(provider, walletAddress, bundle)
        mark({ kind: "pending", hash: id })
        const outcome = await waitForBatch(provider, id, { intervalMs: 1000, maxPolls: 60 })
        // A bundle lands as one on-chain tx; every included row shares its hash.
        const hash = outcome.hashes[0] ?? id
        if (outcome.status === "reverted") {
          mark({ kind: "failed", reason: "Bundle reverted on-chain. Nothing moved." })
        } else {
          mark({ kind: "done", hash })
        }
      } catch (e: any) {
        if (isUserRejection(e)) {
          mark({ kind: "skipped" })
          setBanner("Sweep cancelled: you declined the signature. Nothing was sent.")
        } else {
          // Wallet claimed batch support but refused the bundle — fall back to
          // signing one at a time rather than leaving the user stuck.
          setBanner("Your wallet could not take the bundle as one signature. Signing each swap instead.")
          setCanBatch(false)
          const again = await sweepSequential(provider, included)
          if (again > 0) {
            setStep("review")
            rescanWallet()
            return
          }
        }
      }

      setStep("summary")
      rescanWallet()
      return
    }

    const requotedCount = await sweepSequential(provider, plan)
    setStep(requotedCount > 0 ? "review" : "summary")
    rescanWallet()
  }

  /** Returns how many rows were re-quoted (not signed) because the price moved. */
  const sweepSequential = async (provider: Awaited<ReturnType<typeof prepareSigner>>, plan: WalletToken[]): Promise<number> => {
    if (!walletAddress) return 0
    let requotedCount = 0
    for (const t of plan) {
      const key = t.address.toLowerCase()
      try {
        setStatus((s) => ({ ...s, [key]: { kind: "building" } }))
        const checked = await buildFor(t)
        if (checked.kind === "requote") {
          markRequoted(t, checked)
          requotedCount++
          continue
        }
        const hash = await sendSequential(provider, walletAddress, checked.build.txs, (phase) =>
          setStatus((s) => ({ ...s, [key]: { kind: phase } })),
        )
        setStatus((s) => ({ ...s, [key]: { kind: "pending", hash } }))
        // "timeout" = still propagating; only a real 0x0 receipt counts as a revert.
        const outcome = await waitForSwap(hash, { intervalMs: 750, maxPolls: 40 })
        setStatus((s) => ({
          ...s,
          [key]:
            outcome === "reverted"
              ? { kind: "failed", reason: "Reverted on-chain. Nothing moved." }
              : { kind: "done", hash },
        }))
      } catch (e: any) {
        if (isUserRejection(e)) {
          // The user bailed — stop the whole sweep rather than keep prompting.
          setStatus((s) => ({ ...s, [key]: { kind: "skipped" } }))
          setBanner("Sweep paused: you declined a signature. Remaining tokens were not touched.")
          break
        }
        setStatus((s) => ({ ...s, [key]: { kind: "failed", reason: e?.message ?? "Failed" } }))
      }
    }
    if (requotedCount > 0) {
      setBanner(
        `The price moved on ${requotedCount} token${requotedCount === 1 ? "" : "s"} (more than 1% worse), so ${requotedCount === 1 ? "it was" : "they were"} not signed. Review the new amounts and sweep again.`,
      )
    }
    return requotedCount
  }

  // Chain-verified rescan so swept tokens leave the list immediately, with a
  // second pass once the indexer has priced whatever was bought.
  const rescanWallet = () => {
    if (!walletAddress) return
    const pull = () =>
      mutate(fetchFreshWalletTokens<{ tokens?: WalletToken[]; error?: string }>(walletAddress), { revalidate: false })
    pull()
    setTimeout(pull, 12_000)
  }

  const quotedCount = selectedTokens.filter((t) => status[t.address.toLowerCase()]?.kind === "quoted").length
  // Rows at/above the high-impact line need a typed confirmation before the sweep can be signed.
  const severeRows = selectedTokens.filter((t) => {
    const st = status[t.address.toLowerCase()]
    return st?.kind === "quoted" && impactLevel(st.quote.priceImpactPct) === "severe"
  })
  const worstImpact = severeRows.reduce<number | null>((w, t) => {
    const st = status[t.address.toLowerCase()]
    const v = st?.kind === "quoted" ? st.quote.priceImpactPct : null
    return v !== null && (w === null || v < w) ? v : w
  }, null)
  const quoting = step === "review" && selectedTokens.some((t) => status[t.address.toLowerCase()]?.kind === "quoting")
  const quotedUsd = selectedTokens.reduce((s, t) => {
    const st = status[t.address.toLowerCase()]
    return st?.kind === "quoted" ? s + st.quote.outUsd : s
  }, 0)
  const doneCount = Object.values(status).filter((s) => s.kind === "done").length

  return (
    <div className="flex h-full flex-col gap-2.5 overflow-hidden p-3">
      {/* Header */}
      <div className="flex flex-shrink-0 items-center justify-between">
        <div>
          <h3 className="flex items-center gap-1.5 text-xs font-medium text-white">
            <Zap className="h-3.5 w-3.5 text-yellow-400" />
            Toad Army
          </h3>
          {data && (
          <p className="text-[10px] text-zinc-500">
            {tokens.length} tokens found · {dust.length} under ${threshold}
            {unpriced.length > 0 && ` · ${unpriced.length} no price`}
            {flagged.length > 0 && ` · ${flagged.length} flagged`}
          </p>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <AdvisoryInfoButton />
          <button
            onClick={rescanWallet}
            className="inline-flex h-8 w-8 items-center justify-center rounded text-zinc-500 hover:text-[#e0b23a]"
            aria-label="Rescan wallet"
            disabled={step === "sweeping" || !walletAddress}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!walletAddress ? (
        <div className="flex flex-1 flex-col items-center justify-center py-6">
          <Coins className="mb-3 h-10 w-10 text-zinc-600" />
          <p className="text-xs text-zinc-400">Connect a wallet to sweep dust</p>
        </div>
      ) : isLoading && !data ? (
        <div className="flex flex-1 flex-col items-center justify-center py-6">
          <Loader2 className="mb-3 h-6 w-6 animate-spin text-[#e0b23a]" />
          <p className="text-xs text-zinc-400">Scanning every token on Base...</p>
        </div>
      ) : (
      <>
      <p
        className="-mt-1 block flex-shrink-0 text-center font-serif text-[11px] normal-case italic leading-snug text-[#e0b23a]/90"
        title={`@toadgod1017 · ${HEADER_QUOTE.citation} · post ${HEADER_QUOTE.postId}`}
      >
        &ldquo;{HEADER_QUOTE.text}&rdquo;
        <span className="ml-1 not-italic normal-case text-[9px] tracking-wide text-[#e0b23a]/60">— toadgod, {HEADER_QUOTE.citation}</span>
      </p>

      {/* Controls */}
      <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-1">
          <span className="text-zinc-500">Under</span>
          <div className="flex rounded-md bg-[#001F3F] p-0.5">
            {THRESHOLDS.map((v) => (
              <button
                key={v}
                onClick={() => step === "pick" && setThreshold(v)}
                disabled={step !== "pick"}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  threshold === v ? "bg-[#e0b23a] text-[#001F3F]" : "text-zinc-400 hover:text-white"
                }`}
              >
                ${v}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-zinc-500">Into</span>
          <div className="flex rounded-md bg-[#001F3F] p-0.5">
            {(Object.keys(TARGETS) as TargetKey[]).map((k) => (
              <button
                key={k}
                onClick={() => step === "pick" && setTarget(k)}
                disabled={step !== "pick"}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  target === k ? "bg-[#e0b23a] text-[#001F3F]" : "text-zinc-400 hover:text-white"
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      </div>

      {canSign === false && (
        <div className="flex flex-shrink-0 gap-1.5 rounded-md border border-amber-500/30 bg-amber-950/30 px-2 py-1.5 text-[10px] leading-relaxed text-amber-300">
          <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0" />
          <span>Read-only view. Open this app inside your wallet, Base App, or Farcaster to sign sweeps.</span>
        </div>
      )}

      {(fetchError || data?.error) && (
        <div className="flex-shrink-0 rounded-md border border-red-900/50 bg-red-900/20 px-2 py-1">
          <p className="text-[10px] text-red-400">{data?.error ?? "Could not scan this wallet."}</p>
        </div>
      )}

      {/* Token list */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
        {visible.length === 0 && unpriced.length === 0 && flagged.length === 0 ? (
          <div className="py-6 text-center">
            <Coins className="mx-auto mb-2 h-8 w-8 text-zinc-600" />
            <p className="text-xs text-zinc-400">No dust under ${threshold}</p>
            <p className="text-[10px] text-zinc-600">Raise the threshold or rescan</p>
          </div>
        ) : (
          <>
            {step === "pick" && (
              <div className="flex gap-2 text-[10px]">
                <button
                  onClick={() => setSelected(new Set(visible.map((t) => t.address.toLowerCase())))}
                  className="text-[#e0b23a] hover:text-[#f0c75a]"
                >
                  Select all
                </button>
                <span className="text-zinc-600">|</span>
                <button onClick={() => setSelected(new Set())} className="text-zinc-400 hover:text-zinc-300">
                  Clear
                </button>
              </div>
            )}

            {visible.map((t) => {
              const key = t.address.toLowerCase()
              const isSel = selected.has(key)
              const st = status[key] ?? { kind: "idle" as const }
              return (
                <button
                  key={t.address}
                  onClick={() => toggle(t.address)}
                  disabled={step !== "pick"}
                  className={`flex w-full items-center gap-2 rounded-lg border p-2 text-left transition-all ${
                    isSel
                      ? "border-[#e0b23a]/50 bg-[#e0b23a]/10"
                      : "border-transparent bg-[#001F3F]/50 hover:border-[#e0b23a]/30"
                  } ${st.kind === "no-route" || st.kind === "skipped" ? "opacity-50" : ""}`}
                >
                  <div
                    className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded transition-colors ${
                      isSel ? "bg-[#e0b23a]" : "border border-[#e0b23a]/40"
                    }`}
                  >
                    {isSel && <Check className="h-2.5 w-2.5 text-[#001F3F]" />}
                  </div>

                  <TokenLogo address={t.address} logo={t.logo} symbol={t.symbol} size={24} />

                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1 truncate text-xs font-medium text-white">
                      {t.symbol}
                      <TokenTrustBadge
                        trust={tokenTrust({ address: t.address, listing: lk(listings, t.address), suspicious: t.suspicious, symbol: t.symbol })}
                        compact
                      />
                      {t.suspicious && (
                        <span className="shrink-0 rounded bg-red-950/60 px-1 text-[8px] font-normal uppercase text-red-300">
                          possible spam
                        </span>
                      )}
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">
                      <RowDetail status={st} balance={t.balance} target={target} />
                    </p>
                  </div>

                  <div className="flex-shrink-0 text-right">
                    <p className="text-xs font-medium text-[#e0b23a]">
                      {t.price !== null ? `$${t.balanceUSD.toFixed(2)}` : <span className="text-[10px] text-zinc-500">no price</span>}
                    </p>
                    <RowBadge status={st} />
                  </div>
                </button>
              )
            })}

            {unpriced.length > 0 && step === "pick" && (
              <button
                onClick={() => setShowUnpriced((v) => !v)}
                className="flex w-full items-center justify-center gap-1 py-1 text-[10px] text-zinc-500 hover:text-zinc-300"
              >
                <ChevronDown className={`h-3 w-3 transition-transform ${showUnpriced ? "rotate-180" : ""}`} />
                {showUnpriced ? "Hide" : "Show"} {unpriced.length} with no price (sweepable only if a route exists)
              </button>
            )}
            {flagged.length > 0 && step === "pick" && (
              <button
                onClick={() => setShowFlagged((v) => !v)}
                className="flex w-full items-center justify-center gap-1 py-1 text-[10px] text-red-400/70 hover:text-red-300"
              >
                <ChevronDown className={`h-3 w-3 transition-transform ${showFlagged ? "rotate-180" : ""}`} />
                {showFlagged ? "Hide" : "Show"} {flagged.length} flagged as possible spam/honeypot
              </button>
            )}
          </>
        )}
      </div>

      {banner && (
        <div className="flex flex-shrink-0 items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-950/30 px-2 py-1.5">
          <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
          <p className="flex-1 text-[10px] leading-relaxed text-amber-300">{banner}</p>
          <button onClick={() => setBanner(null)} aria-label="Dismiss">
            <X className="h-3 w-3 text-amber-400/70" />
          </button>
        </div>
      )}

      {/* Footer actions */}
      {visible.length > 0 && (
        <div className="flex-shrink-0 space-y-2 border-t border-[#e0b23a]/20 pt-2">
          {step === "pick" && (
            <>
              <div className="flex justify-between text-xs">
                <span className="text-zinc-400">{selectedTokens.length} selected</span>
                <span className="font-medium text-[#e0b23a]">${totalUsd.toFixed(2)}</span>
              </div>
              <Button
                onClick={reviewSweep}
                disabled={selectedTokens.length === 0 || canSign === false}
                className="w-full rounded-lg bg-[#e0b23a] py-2.5 text-xs font-medium text-[#001F3F] hover:bg-[#f0c75a] disabled:opacity-50"
              >
                Review sweep
              </Button>
            </>
          )}

          {step === "review" && (
            <>
              {riskyCount > 0 && (
                <TrustAcknowledge
                  trusts={[
                    {
                      verified: false,
                      level: "unverified",
                      tier: flaggedSelected > 0 ? "danger" : "caution",
                      reasons: [
                        `${riskyCount} of ${selectedTokens.length} selected tokens are not fully verified (Coinbase / CMC / CoinGecko / DexScreener)${flaggedSelected ? `, ${flaggedSelected} flagged as possible spam/honeypot` : ""}.`,
                        "Unlisted dust can carry transfer taxes or block sells; failed routes are skipped.",
                      ],
                    },
                  ]}
                  checked={armyAck}
                  onChange={setArmyAck}
                />
              )}
              {severeRows.length > 0 && (
                <HighImpactConfirm impactPct={worstImpact} value={typed} onChange={setTyped} />
              )}
              <TobyworldAdvisory buyAddress={TARGETS[target].address} />
              <div className="flex justify-between text-xs">
                <span className="text-zinc-400">
                  {quoting ? "Finding routes..." : `${quotedCount} routable`}
                </span>
                <span className="font-medium text-[#e0b23a]">
                  ≈ {quotedUsd > 0 ? `$${quotedUsd.toFixed(2)}` : "—"} {target}
                </span>
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={reset}
                  variant="outline"
                  className="flex-1 rounded-lg border-[#e0b23a]/30 bg-transparent py-2.5 text-xs text-zinc-300 hover:bg-[#001F3F]"
                >
                  Back
                </Button>
                <Button
                  onClick={executeSweep}
                  disabled={quoting || quotedCount === 0 || (riskyCount > 0 && !armyAck) || (severeRows.length > 0 && !typedConfirmOk(typed))}
                  className="flex-[2] rounded-lg bg-[#e0b23a] py-2.5 text-xs font-medium text-[#001F3F] hover:bg-[#f0c75a] disabled:opacity-50"
                >
                  {quoting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <Zap className="mr-1.5 h-3 w-3" />
                      {canBatch && quotedCount > 1
                        ? `Sweep ${quotedCount} tokens · 1 signature`
                        : `Sign ${quotedCount} swap${quotedCount === 1 ? "" : "s"}`}
                    </>
                  )}
                </Button>
              </div>
              <p className="text-center text-[10px] leading-relaxed text-zinc-600">
                {canBatch
                  ? "All selected swaps (and their exact-amount approvals) are bundled into one atomic transaction. One signature, all or nothing."
                  : "Each swap is a separate signature in your wallet. Approvals are exact-amount, never unlimited."}
              </p>
            </>
          )}

          {step === "sweeping" && (
            <div className="flex items-center justify-center gap-2 py-2 text-xs text-[#e0b23a]">
              <Loader2 className="h-4 w-4 animate-spin" />
              {canBatch ? "Confirm the bundle in your wallet..." : "Confirm each swap in your wallet..."}
            </div>
          )}

          {step === "summary" && (
            <>
              <div className="flex justify-between text-xs">
                <span className="text-zinc-400">Sweep finished</span>
                <span className="font-medium text-[#e0b23a]">
                  {doneCount} swap{doneCount === 1 ? "" : "s"} landed
                </span>
              </div>
              <Button
                onClick={() => {
                  reset()
                  rescanWallet()
                }}
                className="w-full rounded-lg bg-[#001F3F] py-2.5 text-xs font-medium text-white hover:bg-[#0b2d57]"
              >
                Rescan wallet
              </Button>
            </>
          )}
        </div>
      )}
      </>
      )}
    </div>
  )
}

function RowDetail({ status, balance, target }: { status: RowStatus; balance: string; target: string }) {
  const bal = Number(balance)
  const balText = bal >= 1000 ? bal.toLocaleString(undefined, { maximumFractionDigits: 0 }) : bal.toFixed(4)
  switch (status.kind) {
    case "quoted": {
      const imp = status.quote.priceImpactPct
      return (
        <>
          → {Number(status.quote.outAmount).toLocaleString(undefined, { maximumFractionDigits: 6 })} {target}
          {imp !== null && impactLevel(imp) === "severe" && <span className="font-semibold text-red-400"> · {imp.toFixed(1)}% impact</span>}
          {imp !== null && impactLevel(imp) === "warn" && <span className="text-amber-400"> · {imp.toFixed(1)}% impact</span>}
          {status.quote.requotedBps !== undefined && (
            <span className="text-[#e0b23a]"> · ↻ re-quoted −{(status.quote.requotedBps / 100).toFixed(2)}%</span>
          )}
        </>
      )
    }
    case "no-route":
      return <span className="text-zinc-500">{status.reason}</span>
    case "failed":
      return <span className="text-red-400">{status.reason}</span>
    case "done":
    case "pending":
      return (
        <a
          href={`https://basescan.org/tx/${status.hash}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-0.5 text-zinc-400 underline-offset-2 hover:text-[#e0b23a] hover:underline"
        >
          BaseScan <ExternalLink className="h-2.5 w-2.5" />
        </a>
      )
    default:
      return <>{balText}</>
  }
}

function RowBadge({ status }: { status: RowStatus }) {
  const cls = "mt-0.5 inline-block rounded px-1 py-px text-[9px] font-medium"
  switch (status.kind) {
    case "quoting":
      return <Loader2 className="ml-auto mt-0.5 h-3 w-3 animate-spin text-zinc-500" />
    case "quoted":
      return <span className={`${cls} bg-[#e0b23a]/20 text-[#e0b23a]`}>ready</span>
    case "no-route":
      return <span className={`${cls} bg-[#001F3F] text-zinc-500`}>no route</span>
    case "building":
      return <span className={`${cls} bg-[#e0b23a]/10 text-[#e0b23a]/80`}>routing…</span>
    case "approving":
      return <span className={`${cls} bg-[#e0b23a]/10 text-[#e0b23a]/80`}>approve…</span>
    case "signing":
      return <span className={`${cls} bg-[#e0b23a]/10 text-[#e0b23a]/80`}>sign…</span>
    case "pending":
      return <span className={`${cls} bg-[#e0b23a]/10 text-[#e0b23a]/80`}>landing…</span>
    case "done":
      return <span className={`${cls} bg-[#e0b23a] text-[#001F3F]`}>done</span>
    case "failed":
      return <span className={`${cls} bg-red-900/60 text-red-300`}>failed</span>
    case "skipped":
      return <span className={`${cls} bg-[#001F3F] text-zinc-500`}>skipped</span>
    default:
      return null
  }
}
