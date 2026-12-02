"use client"

import { useEffect, useState } from "react"
import { ArrowDownLeft, ArrowUpRight, ExternalLink, Repeat, TriangleAlert } from "lucide-react"
import { Panel, ScreenHeader, fmtTokenAmount } from "./wallet-ui"
import { timeAgo, type ActivityItem } from "@/lib/wallet-activity"
import { shortAddr } from "@/lib/wallet-send"

/** Known pond tickers render in their canonical caps (TOBY, not toby / Toby). */
const KNOWN_TICKERS: Record<string, string> = {
  TOBY: "TOBY",
  TABOSHI: "TABOSHI",
  PATIENCE: "PATIENCE",
  BUSHID0TOADZ7: "BUSHID0TOADZ7",
  ETH: "ETH",
  WETH: "WETH",
  USDC: "USDC",
}

function formatAsset(asset?: string | null): string {
  if (!asset) return "token"
  const key = asset.replace(/^\$/, "").toUpperCase()
  return KNOWN_TICKERS[key] ?? asset
}


export function WalletActivity({ address, onBack, initial }: { address: string; onBack: () => void; initial?: ActivityItem[] }) {
  const [items, setItems] = useState<ActivityItem[] | null>(initial ?? null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (initial) return
    let live = true
    fetch(`/api/wallet/activity?address=${address}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!live) return
        setItems(j.items ?? [])
        if (j.error) setError(j.error)
      })
      .catch(() => live && setError("Activity is unavailable right now."))
    return () => {
      live = false
    }
  }, [address, initial])

  return (
    <div>
      <ScreenHeader title="Activity" onBack={onBack} />
      <Panel>
        {items === null && !error && (
          <ul className="divide-y divide-[#e0b23a]/10">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-3">
                <span className="h-8 w-8 animate-pulse rounded-full bg-zinc-700/50" />
                <span className="h-3 flex-1 animate-pulse rounded bg-zinc-700/50" />
              </li>
            ))}
          </ul>
        )}
        {error && <p className="px-4 py-3 text-xs text-amber-300">{error}</p>}
        {items && items.length === 0 && !error && <p className="px-4 py-4 text-sm text-zinc-400">No activity on Base yet.</p>}
        {items && items.length > 0 && (
          <ul className="divide-y divide-[#e0b23a]/10">
            {items.map((t, i) => {
              const sent = t.direction === "sent"
              const Icon = t.kind === "call" ? Repeat : sent ? ArrowUpRight : ArrowDownLeft
              const label = t.kind === "call" ? (t.method ? prettyMethod(t.method) : "Contract call") : sent ? `Sent ${formatAsset(t.asset)}` : t.direction === "self" ? `Moved ${formatAsset(t.asset)}` : `Received ${formatAsset(t.asset)}`
              return (
                <li key={`${t.hash}-${i}`}>
                  <a href={`https://basescan.org/tx/${t.hash}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[#e0b23a]/5">
                    <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${sent ? "bg-[#001126] text-zinc-300" : "bg-[#e0b23a]/15 text-[#e0b23a]"}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-white">
                        {label}
                        {t.status === "failed" && <span className="ml-1.5 text-[11px] text-red-300"><TriangleAlert className="mr-0.5 inline h-3 w-3" />failed</span>}
                      </span>
                      <span className="block truncate text-[11px] text-zinc-500">
                        {t.counterparty ? `${sent ? "to" : "from"} ${shortAddr(t.counterparty)} · ` : ""}{timeAgo(t.timestamp)}
                      </span>
                    </span>
                    {t.amount && Number(t.amount) !== 0 && (
                      <span className={`text-sm font-medium ${sent ? "text-zinc-200" : "text-[#e0b23a]"}`}>
                        {sent ? "−" : "+"}{fmtTokenAmount(t.amount)}
                      </span>
                    )}
                    <ExternalLink className="h-3 w-3 shrink-0 text-zinc-600" />
                  </a>
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      <p className="mt-2 px-1 text-[11px] text-zinc-500">Tap any row to see it on Basescan.</p>
    </div>
  )
}

function prettyMethod(m: string): string {
  const s = m.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ")
  return s.charAt(0).toUpperCase() + s.slice(1)
}
