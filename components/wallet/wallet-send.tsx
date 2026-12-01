"use client"

import { useEffect, useMemo, useState } from "react"
import { ArrowUpRight, Check, ExternalLink, Loader2, ShieldCheck, TriangleAlert } from "lucide-react"
import { GhostButton, GoldButton, Panel, ScreenHeader, fmtTokenAmount, fmtUsd } from "./wallet-ui"
import type { WalletToken } from "./types"
import {
  buildSendTx, checkSend, classifyRecipient, formatAmount, gasReserveWei, maxSendable, parseAmount, shortAddr,
  GAS_LIMIT_ETH, GAS_LIMIT_TOKEN,
} from "@/lib/wallet-send"

type Resolved = { address: string; name: string | null; source: "address" | "base" | "ens"; isContract: boolean | null; smartWallet?: string | null; gasPriceWei: string | null }
type Phase = "form" | "review" | "signing" | "pending" | "done" | "error"

export type SendSigner = (tx: { to: string; data: string; value: string }) => Promise<string>
export type SendWaiter = (hash: string) => Promise<"confirmed" | "reverted" | "timeout">

/** "1000000.5" -> "1,000,000.5" without rounding what the user typed. */
function fmtExact(input: string): string {
  const [w, f] = input.replace(/,/g, "").trim().split(".")
  const whole = (w || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return f ? `${whole}.${f}` : whole
}

export function WalletSend({
  address,
  tokens,
  onBack,
  sign,
  waitFor,
  onSent,
  initialSymbol,
}: {
  address: string
  tokens: WalletToken[]
  onBack: () => void
  /** Hands the unsigned tx to the user's own wallet, which signs it. Returns the hash. */
  sign: SendSigner
  waitFor: SendWaiter
  onSent: () => void
  initialSymbol?: string
}) {
  const sendable = useMemo(() => tokens.filter((t) => !t.suspicious && BigInt(t.rawBalance || "0") > 0n), [tokens])
  const [tokenAddr, setTokenAddr] = useState<string>(() => (sendable.find((t) => t.symbol === initialSymbol) ?? sendable[0])?.address ?? "")
  const token = sendable.find((t) => t.address === tokenAddr) ?? sendable[0]
  const eth = tokens.find((t) => t.isNative)
  const [toInput, setToInput] = useState("")
  const [amountInput, setAmountInput] = useState("")
  const [resolved, setResolved] = useState<Resolved | null>(null)
  const [resolveError, setResolveError] = useState<string | null>(null)
  const [resolving, setResolving] = useState(false)
  const [phase, setPhase] = useState<Phase>("form")
  const [ack, setAck] = useState(false)
  const [hash, setHash] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Resolve / check the recipient as the user types (debounced).
  useEffect(() => {
    setResolved(null)
    setResolveError(null)
    setAck(false)
    const r = classifyRecipient(toInput)
    if (r.kind === "empty") return
    if (r.kind === "invalid") {
      setResolveError(r.reason)
      return
    }
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      setResolving(true)
      try {
        const res = await fetch(`/api/wallet/recipient?input=${encodeURIComponent(toInput.trim())}`, { signal: ctl.signal })
        const j = await res.json()
        if (!j.ok) setResolveError(j.error ?? "Couldn't check that address.")
        else setResolved(j)
      } catch (e) {
        if (!ctl.signal.aborted) setResolveError("Couldn't check that address right now.")
      } finally {
        if (!ctl.signal.aborted) setResolving(false)
      }
    }, 350)
    return () => {
      ctl.abort()
      clearTimeout(t)
    }
  }, [toInput])

  if (!token) {
    return (
      <div>
        <ScreenHeader title="Send" onBack={onBack} />
        <Panel className="p-4 text-sm text-zinc-300">Nothing to send yet. Receive some ETH on Base first.</Panel>
      </div>
    )
  }

  const decimals = token.decimals
  const balanceRaw = BigInt(token.rawBalance || "0")
  const ethRaw = BigInt(eth?.rawBalance || "0")
  const gasPrice = resolved?.gasPriceWei ? BigInt(resolved.gasPriceWei) : null
  const reserve = gasReserveWei(gasPrice, token.isNative)
  const amountRaw = parseAmount(amountInput, decimals)
  const amountUsd = amountRaw && token.price ? Number(formatAmount(amountRaw, decimals, 8)) * token.price : null
  const feeWei = gasPrice ? gasPrice * (token.isNative ? GAS_LIMIT_ETH : GAS_LIMIT_TOKEN) : null
  const feeUsd = feeWei != null && eth?.price ? (Number(feeWei) / 1e18) * eth.price : null
  const checks =
    resolved && amountRaw
      ? checkSend({
          from: address, to: resolved.address, tokenAddress: token.address, tokenSymbol: token.symbol, amountRaw,
          balanceRaw, ethBalanceRaw: ethRaw, reserveWei: reserve, recipientIsContract: resolved.isContract, recipientSmartWallet: resolved.smartWallet ?? null,
        })
      : null
  const amountError = amountInput && !amountRaw ? `Enter a number with up to ${decimals} decimals.` : null
  const canReview = !!checks && checks.errors.length === 0 && !resolving

  const setMax = () => setAmountInput(formatAmount(maxSendable(balanceRaw, token.isNative, reserve), decimals, Math.min(decimals, 8)))

  const send = async () => {
    if (!resolved || !amountRaw || !checks || checks.errors.length) return
    setError(null)
    setPhase("signing")
    try {
      const tx = buildSendTx({ tokenAddress: token.address, to: resolved.address, amountRaw })
      const h = await sign(tx)
      setHash(h)
      setPhase("pending")
      const r = await waitFor(h)
      if (r === "reverted") {
        setError("The transaction failed on-chain. Your funds did not move (only the fee was spent).")
        setPhase("error")
      } else {
        setPhase("done")
        onSent()
      }
    } catch (e: any) {
      const msg = String(e?.message ?? e)
      setError(/reject|denied|cancel/i.test(msg) ? "You cancelled in your wallet. Nothing was sent." : msg.slice(0, 200))
      setPhase("error")
    }
  }

  if (phase === "done" || phase === "pending" || (phase === "error" && hash)) {
    return (
      <div>
        <ScreenHeader title="Send" onBack={onBack} />
        <Panel className="flex flex-col items-center p-6 text-center">
          {phase === "pending" ? <Loader2 className="h-8 w-8 animate-spin text-[#e0b23a]" /> : phase === "done" ? <Check className="h-8 w-8 text-[#e0b23a]" /> : <TriangleAlert className="h-8 w-8 text-red-400" />}
          <p className="mt-3 text-base font-semibold text-white">
            {phase === "pending" ? "Sending…" : phase === "done" ? "Sent" : "Not sent"}
          </p>
          <p className="mt-1 text-sm text-zinc-300">
            {amountInput} {token.symbol} to {resolved?.name ?? shortAddr(resolved?.address ?? "")}
          </p>
          {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
          {hash && (
            <a href={`https://basescan.org/tx/${hash}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs text-[#e0b23a] hover:underline">
              View on Basescan <ExternalLink className="h-3 w-3" />
            </a>
          )}
          <div className="mt-5 w-full"><GhostButton onClick={onBack}>Back to wallet</GhostButton></div>
        </Panel>
      </div>
    )
  }

  if (phase !== "form" && resolved && amountRaw && checks) {
    return (
      <div>
        <ScreenHeader title="Review send" onBack={() => setPhase("form")} />
        <Panel className="divide-y divide-[#e0b23a]/10">
          <div className="p-4">
            <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-500">You send</p>
            <p className="mt-1 text-2xl font-semibold text-white">{fmtExact(amountInput)} {token.symbol}</p>
            <p className="text-xs text-zinc-400">{amountUsd != null ? `≈ ${fmtUsd(amountUsd)}` : "USD value unavailable"}</p>
          </div>
          <dl className="space-y-2 p-4 text-[13px]">
            <Row k="To">
              <span className="text-right">
                {resolved.name && <span className="block text-white">{resolved.name}</span>}
                <span className="block break-all font-mono text-[11px] text-zinc-300">{resolved.address}</span>
              </span>
            </Row>
            <Row k="From"><span className="font-mono text-[11px] text-zinc-300">{shortAddr(address)}</span></Row>
            <Row k="Network"><span className="text-zinc-200">Base</span></Row>
            <Row k="Network fee"><span className="text-zinc-200">{feeUsd != null ? `≈ ${fmtUsd(feeUsd)}` : "a few cents or less"}</span></Row>
          </dl>
          {(checks.warnings.length > 0 || checks.info.length > 0 || resolved.source === "ens") && (
            <div className="space-y-2 p-4">
              {resolved.source === "ens" && (
                <p className="text-[12px] leading-relaxed text-zinc-300">
                  {resolved.name} has no Base-specific address, so its Ethereum address is used. That is right for normal wallets; ask the owner if unsure.
                </p>
              )}
              {checks.info.map((m) => (
                <p key={m} data-testid="smart-wallet-note" className="flex gap-2 rounded-lg border border-[#e0b23a]/35 bg-[#e0b23a]/10 p-2.5 text-[12px] leading-relaxed text-[#ffe9a8]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#e0b23a]" />
                  {m}
                </p>
              ))}
              {checks.warnings.map((w) => (
                <p key={w} className="flex gap-2 rounded-lg border border-red-500/40 bg-red-950/30 p-2.5 text-[12px] leading-relaxed text-red-100">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  {w}
                </p>
              ))}
              {checks.needsAck && (
                <label className="flex items-start gap-2 text-[12px] text-zinc-200">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 accent-[#e0b23a]" />
                  I understand the risk and checked this address.
                </label>
              )}
            </div>
          )}
          <div className="space-y-1 p-4 text-[11px] text-zinc-500">
            {checks.notes.map((n) => <p key={n}>{n}</p>)}
          </div>
        </Panel>
        {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
        <div className="mt-3">
          <GoldButton onClick={send} disabled={phase === "signing" || (checks.needsAck && !ack)}>
            {phase === "signing" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />}
            {phase === "signing" ? "Confirm in your wallet…" : "Send"}
          </GoldButton>
          <p className="mt-2 text-center text-[11px] text-zinc-500">Your wallet opens to confirm. Nothing moves until you approve it.</p>
        </div>
      </div>
    )
  }

  return (
    <div>
      <ScreenHeader title="Send" onBack={onBack} />
      <div className="space-y-3">
        <Panel className="p-4">
          <label className="text-[11px] uppercase tracking-[0.16em] text-zinc-500" htmlFor="send-token">Token</label>
          <select
            id="send-token"
            value={token.address}
            onChange={(e) => { setTokenAddr(e.target.value); setAmountInput("") }}
            className="mt-1.5 w-full rounded-lg border border-[#e0b23a]/20 bg-[#001126] px-3 py-2.5 text-sm text-white focus:border-[#e0b23a]/60 focus:outline-none"
          >
            {sendable.map((t) => (
              <option key={t.address} value={t.address}>
                {t.symbol} · {fmtTokenAmount(t.balance)} available
              </option>
            ))}
          </select>
        </Panel>

        <Panel className="p-4">
          <label className="text-[11px] uppercase tracking-[0.16em] text-zinc-500" htmlFor="send-to">To</label>
          <input
            id="send-to"
            value={toInput}
            onChange={(e) => setToInput(e.target.value)}
            placeholder="0x… address, name.eth or name.base.eth"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="mt-1.5 w-full rounded-lg border border-[#e0b23a]/20 bg-[#001126] px-3 py-2.5 font-mono text-[13px] text-white placeholder:font-sans placeholder:text-zinc-600 focus:border-[#e0b23a]/60 focus:outline-none"
          />
          <div className="mt-1.5 min-h-[18px] text-[11px]">
            {resolving && <span className="text-zinc-500">Checking…</span>}
            {resolveError && <span className="text-amber-300">{resolveError}</span>}
            {resolved && !resolving && (
              <span className="text-zinc-400">
                <Check className="mr-1 inline h-3 w-3 text-[#e0b23a]" />
                {resolved.name ? `${resolved.name} → ${shortAddr(resolved.address)}` : "Valid Base address"}
                {resolved.smartWallet ? (
                  <span className="ml-1 text-[#e0b23a]">· {resolved.smartWallet}</span>
                ) : (
                  resolved.isContract && <span className="ml-1 text-amber-300">· smart contract</span>
                )}
              </span>
            )}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="flex items-center justify-between">
            <label className="text-[11px] uppercase tracking-[0.16em] text-zinc-500" htmlFor="send-amount">Amount</label>
            <span className="text-[11px] text-zinc-500">Balance {fmtTokenAmount(token.balance)} {token.symbol}</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-[#e0b23a]/20 bg-[#001126] px-3 focus-within:border-[#e0b23a]/60">
            <input
              id="send-amount"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value.replace(/[^0-9.,]/g, ""))}
              placeholder="0.0"
              className="w-full bg-transparent py-2.5 text-lg text-white placeholder:text-zinc-600 focus:outline-none"
            />
            <span className="text-sm text-zinc-400">{token.symbol}</span>
            <button onClick={setMax} className="rounded-md border border-[#e0b23a]/40 px-2 py-1 text-[11px] font-semibold text-[#e0b23a] hover:bg-[#e0b23a]/10">
              Max
            </button>
          </div>
          <div className="mt-1.5 min-h-[18px] text-[11px]">
            {amountError ? (
              <span className="text-amber-300">{amountError}</span>
            ) : checks?.errors.length ? (
              <span className="text-amber-300">{checks.errors[0]}</span>
            ) : amountUsd != null ? (
              <span className="text-zinc-400">≈ {fmtUsd(amountUsd)}{token.isNative ? " · Max keeps a little ETH for the fee" : ""}</span>
            ) : token.isNative ? (
              <span className="text-zinc-500">Max keeps a little ETH for the network fee.</span>
            ) : null}
          </div>
        </Panel>

        <GoldButton onClick={() => setPhase("review")} disabled={!canReview}>Review</GoldButton>
      </div>
    </div>
  )
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-zinc-500">{k}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}
