"use client"

import {
  TrendingUp,
  TrendingDown,
  ShieldCheck,
  ShieldAlert,
  TriangleAlert,
  Flame,
  Droplets,
  Wallet,
  ExternalLink,
  Gem,
  Trophy,
  Scroll,
  Crown,
} from "lucide-react"
import { TokenTrustBadge } from "@/components/token-trust-badge"
import { tokenTrust } from "@/lib/token-trust"

const trustOf = (t: any) =>
  t?.trust ??
  tokenTrust({ address: t?.address, verified: t?.verified ?? t?.isCurated ?? t?.inVerifiedRegistry, riskLevel: t?.riskLevel, warnings: t?.warnings })

/* ---------------------------------- shell --------------------------------- */

function Card({
  title,
  accent = "emerald",
  children,
}: {
  title: string
  accent?: "emerald" | "amber" | "red" | "blue"
  children: React.ReactNode
}) {
  const ring = {
    emerald: "border-emerald-500/25 bg-emerald-950/20 text-emerald-400",
    amber: "border-amber-500/25 bg-amber-950/20 text-amber-400",
    red: "border-red-500/25 bg-red-950/20 text-red-400",
    blue: "border-blue-500/25 bg-blue-950/20 text-blue-400",
  }[accent]
  const [borderCls, bgCls, textCls] = ring.split(" ")

  return (
    <div className={`mt-2 overflow-hidden rounded-xl border ${borderCls} bg-[#001126]/80`}>
      <div className={`border-b border-[#1652F0]/20 ${bgCls} px-3 py-1.5`}>
        <span className={`font-serif text-[10px] uppercase tracking-[0.18em] ${textCls}`}>
          {title}
        </span>
      </div>
      {children}
    </div>
  )
}

const fmtUsd = (n: number | null | undefined, dp = 2) =>
  n === null || n === undefined ? "—" : `$${n < 0.01 && n > 0 ? n.toExponential(2) : n.toLocaleString(undefined, { maximumFractionDigits: dp })}`

const compact = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : `$${Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n)}`

function RiskBadge({ level }: { level?: string }) {
  if (!level) return null
  const map: Record<string, string> = {
    safe: "border-emerald-500/30 bg-[#1652F0]/10 text-emerald-400",
    moderate: "border-blue-500/30 bg-blue-500/10 text-blue-400",
    risky: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    dangerous: "border-red-500/30 bg-red-500/10 text-red-400",
  }
  const Icon = level === "safe" ? ShieldCheck : level === "dangerous" ? ShieldAlert : TriangleAlert
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
        map[level] ?? map.moderate
      }`}
    >
      <Icon className="h-2.5 w-2.5" />
      {level}
    </span>
  )
}

function Change({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined) return <span className="text-zinc-600">—</span>
  const up = pct >= 0
  const Icon = up ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-0.5 font-mono ${up ? "text-emerald-400" : "text-red-400"}`}>
      <Icon className="h-3 w-3" />
      {up ? "+" : ""}
      {pct.toFixed(2)}%
    </span>
  )
}

/* ------------------------------- quote card ------------------------------- */

export function QuoteCard({ data }: { data: any }) {
  const impact = data.priceImpactPct as number | null
  return (
    <Card title="Quote" accent={impact !== null && impact <= -5 ? "amber" : "emerald"}>
      <div className="px-3 py-2.5">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="font-mono text-zinc-300">
            {data.sell?.amount} <span className="text-zinc-500">{data.sell?.symbol}</span>
            <TokenTrustBadge trust={data.sellTrust} compact className="ml-1 align-middle" />
          </span>
          <span className="text-zinc-600">→</span>
          <span className="truncate font-mono font-semibold text-emerald-400">
            {data.buy?.amount} <span className="text-zinc-400">{data.buy?.symbol}</span>
            <TokenTrustBadge trust={data.buyTrust} compact className="ml-1 align-middle" />
          </span>
        </div>
        <dl className="mt-2 space-y-1 border-t border-[#1652F0]/20 pt-2 text-[11px]">
          <div className="flex justify-between">
            <dt className="text-zinc-500">Rate</dt>
            <dd className="font-mono text-zinc-300">
              1 {data.sell?.symbol} = {data.rate} {data.buy?.symbol}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-zinc-500">Price impact</dt>
            <dd className={`font-mono ${impact !== null && impact <= -5 ? "text-amber-400" : "text-zinc-300"}`}>
              {impact !== null ? `${impact.toFixed(2)}%` : "—"}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-zinc-500">Gas</dt>
            <dd className="font-mono text-zinc-300">~{fmtUsd(data.gasUsd, 4)}</dd>
          </div>
        </dl>
        {Array.isArray(data.warnings) && data.warnings.length > 0 && (
          <ul className="mt-2 space-y-1 border-t border-[#1652F0]/20 pt-2">
            {data.warnings.map((w: string) => (
              <li key={w} className="flex gap-1.5 text-[10px] leading-relaxed text-amber-300/90">
                <TriangleAlert className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

/* ------------------------------- token cards ------------------------------ */

/** Tool outputs use model-facing keys (priceUSD, change24h "x%"); normalize for display. */
function norm(t: any) {
  const chg = t.change24hPct ?? (typeof t.change24h === "string" ? parseFloat(t.change24h) : t.change24h)
  return {
    ...t,
    priceUsd: t.priceUsd ?? t.priceUSD ?? null,
    liquidityUsd: t.liquidityUsd ?? t.liquidityUSD ?? null,
    volume24hUsd: t.volume24hUsd ?? t.volume24hUSD ?? null,
    fdvUsd: t.fdvUsd ?? t.fdvUSD ?? null,
    change24hPct: Number.isFinite(chg) ? chg : null,
  }
}

function TokenRow({ t: raw }: { t: any }) {
  const t = norm(raw)
  return (
    <li className="flex items-center justify-between gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs font-semibold text-zinc-200">{t.symbol}</span>
          <TokenTrustBadge trust={trustOf(t)} />
          <RiskBadge level={t.riskLevel} />
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[10px] text-zinc-500">
          <span className="flex items-center gap-0.5">
            <Droplets className="h-2.5 w-2.5" />
            {compact(t.liquidityUsd)}
          </span>
          <span>vol {compact(t.volume24hUsd)}</span>
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="font-mono text-xs text-zinc-200">{fmtUsd(t.priceUsd, 6)}</div>
        <div className="text-[10px]">
          <Change pct={t.change24hPct} />
        </div>
      </div>
    </li>
  )
}

export function TokenListCard({ data, title }: { data: any; title: string }) {
  const tokens: any[] = data.tokens ?? data.results ?? []
  if (tokens.length === 0) {
    return (
      <Card title={title} accent="amber">
        <p className="px-3 py-2.5 text-[11px] text-zinc-400">No tokens matched.</p>
      </Card>
    )
  }
  return (
    <Card title={title}>
      <ul className="divide-y divide-zinc-800">
        {tokens.slice(0, 8).map((t) => (
          <TokenRow key={t.address ?? t.symbol} t={t} />
        ))}
      </ul>
    </Card>
  )
}

export function TokenDetailCard({ data }: { data: any }) {
  const t = norm(data.token ?? data)
  return (
    <Card title={t.symbol ?? "Token"} accent={t.riskLevel === "dangerous" ? "red" : "emerald"}>
      <div className="px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-zinc-100">{t.name ?? t.symbol}</span>
              <TokenTrustBadge trust={trustOf(t)} />
              <RiskBadge level={t.riskLevel} />
            </div>
            <a
              href={`https://basescan.org/token/${t.address}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-zinc-500 hover:text-emerald-400"
            >
              {t.address?.slice(0, 6)}…{t.address?.slice(-4)}
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          </div>
          <div className="shrink-0 text-right">
            <div className="font-mono text-sm text-zinc-100">{fmtUsd(t.priceUsd, 8)}</div>
            <div className="text-[10px]">
              <Change pct={t.change24hPct} />
            </div>
          </div>
        </div>

        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[#1652F0]/20 pt-2 text-[11px]">
          <Stat label="Liquidity" value={compact(t.liquidityUsd)} />
          <Stat label="24h volume" value={compact(t.volume24hUsd)} />
          <Stat label="FDV" value={compact(t.fdvUsd)} />
          <Stat label="Pairs" value={String(t.pairCount ?? "—")} />
        </dl>

        {Array.isArray(t.warnings) && t.warnings.length > 0 && (
          <ul className="mt-2 space-y-1 border-t border-[#1652F0]/20 pt-2">
            {t.warnings.map((w: string) => (
              <li key={w} className="flex gap-1.5 text-[10px] leading-relaxed text-amber-300/90">
                <TriangleAlert className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="font-mono text-zinc-300">{value}</dd>
    </div>
  )
}

/* ----------------------------- portfolio card ----------------------------- */

export function PortfolioCard({ data }: { data: any }) {
  // getPortfolioBreakdown returns totalValueUSD as an already-formatted string
  // (e.g. "$1234.56"), plus holdings with `valueUSD` and `percent`.
  const holdings: any[] = data.holdings ?? []
  const total: string = data.totalValueUSD ?? "—"

  return (
    <Card title="Portfolio">
      <div className="flex items-baseline justify-between gap-2 px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          <Wallet className="h-3 w-3" />
          Total value
        </span>
        <span className="font-mono text-base font-semibold text-emerald-400">{total}</span>
      </div>

      {holdings.length > 0 && (
        <ul className="divide-y divide-zinc-800 border-t border-[#1652F0]/20">
          {holdings.slice(0, 10).map((h) => (
            <li key={h.symbol} className="px-3 py-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-medium text-zinc-300">{h.symbol}</span>
                <span className="flex shrink-0 items-baseline gap-2">
                  <span className="font-mono text-[10px] text-zinc-500">{h.balance}</span>
                  <span className="font-mono text-[11px] text-zinc-200">{fmtUsd(h.valueUSD)}</span>
                </span>
              </div>
              {typeof h.percent === "number" && (
                <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-[#001F3F]">
                  <div
                    className="h-full rounded-full bg-[#1652F0]/70"
                    style={{ width: `${Math.min(100, h.percent)}%` }}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {data.note && (
        <p className="border-t border-[#1652F0]/20 px-3 py-2 text-[10px] leading-relaxed text-zinc-500">
          {data.note}
        </p>
      )}
    </Card>
  )
}

/* -------------------------------- gas card -------------------------------- */

export function GasCard({ data }: { data: any }) {
  // getGasStatus returns gasPriceGwei / networkCondition / estimatedSwapCostUsd.
  const gwei: number | undefined = data.gasPriceGwei
  const condition: string = data.networkCondition ?? "unknown"
  const hot = condition === "elevated" || (gwei ?? 0) >= 1

  return (
    <Card title="Base Gas" accent={hot ? "amber" : "emerald"}>
      <div className="flex items-center justify-between gap-3 px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-[11px] capitalize text-zinc-400">
          <Flame className={`h-3.5 w-3.5 ${hot ? "text-amber-400" : "text-emerald-400"}`} />
          {condition}
        </span>
        <span className="font-mono text-sm text-zinc-100">
          {gwei !== undefined ? `${gwei} gwei` : "—"}
        </span>
      </div>
      {data.estimatedSwapCostUsd != null && (
        <div className="flex justify-between border-t border-[#1652F0]/20 px-3 py-1.5 text-[11px]">
          <span className="text-zinc-500">Typical swap</span>
          <span className="font-mono text-zinc-300">~{fmtUsd(data.estimatedSwapCostUsd, 4)}</span>
        </div>
      )}
    </Card>
  )
}

/* ------------------------------ NFT vault card ---------------------------- */

export function NftVaultCard({ data }: { data: any }) {
  const collections: any[] = data.collections ?? []
  const unavailable: string[] = data.unavailable ?? []

  return (
    <Card title="NFT Vault" accent="blue">
      <div className="flex items-baseline justify-between gap-2 px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          <Gem className="h-3 w-3" />
          Artifacts held
        </span>
        <span className="font-mono text-base font-semibold text-blue-300">
          {data.totalUnits ?? 0}
          <span className="ml-1 text-[10px] font-normal text-zinc-500">({data.totalUnique ?? 0} unique)</span>
        </span>
      </div>

      {collections.length === 0 ? (
        <p className="border-t border-[#1652F0]/20 px-3 py-2 text-[11px] leading-relaxed text-zinc-400">
          No TobyWorld artifacts in this pond yet.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-800 border-t border-[#1652F0]/20">
          {collections.map((c) => (
            <li key={c.key} className="px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-medium text-zinc-200">{c.shortName}</span>
                <span className="font-mono text-[11px] text-zinc-300">
                  {c.totalUnits}
                  <span className="text-zinc-600"> × </span>
                  <span className="text-[10px] text-zinc-500">{c.standard}</span>
                </span>
              </div>
              {c.items?.length > 0 && (
                <div className="mt-1.5 flex gap-1.5 overflow-x-auto">
                  {c.items.map((n: any) => (
                    <div
                      key={`${c.key}-${n.tokenId}`}
                      className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md border border-[#1652F0]/20 bg-[#001126]"
                      title={n.name}
                    >
                      {n.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={n.image} alt={n.name} className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <Gem className="m-auto h-full w-4 text-zinc-600" />
                      )}
                      {n.rarityRank && (
                        <span className="absolute bottom-0 right-0 rounded-tl bg-[#000d1a]/90 px-1 font-mono text-[8px] text-blue-300">
                          #{n.rarityRank}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {unavailable.length > 0 && (
        <p className="border-t border-[#1652F0]/20 px-3 py-1.5 text-[10px] text-zinc-500">
          Unreachable right now: {unavailable.join(", ")}
        </p>
      )}
    </Card>
  )
}

/* ---------------------------- leaderboard card ---------------------------- */

export function LeaderboardCard({ data }: { data: any }) {
  const top: any[] = data.top ?? []
  const me = data.me

  return (
    <Card title="Pond Leaderboard" accent="amber">
      {me && (
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <Trophy className="h-3 w-3 text-amber-400" />
            Your rank
          </span>
          <span className="font-mono text-sm font-semibold text-amber-300">
            #{me.rank}
            <span className="ml-1.5 text-[10px] font-normal text-zinc-500">
              {Number(me.points).toLocaleString()} pts
            </span>
          </span>
        </div>
      )}
      <ol className={`divide-y divide-zinc-800 ${me ? "border-t border-[#1652F0]/20" : ""}`}>
        {top.map((u) => (
          <li
            key={`${u.rank}-${u.name}`}
            className={`flex items-center gap-2 px-3 py-1.5 ${u.isCurrentUser ? "bg-amber-500/10" : ""}`}
          >
            <span className="w-6 shrink-0 font-mono text-[11px] text-zinc-500">
              {u.rank === 1 ? <Crown className="h-3.5 w-3.5 text-amber-400" /> : `#${u.rank}`}
            </span>
            {u.pfpUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={u.pfpUrl} alt="" className="h-5 w-5 shrink-0 rounded-full object-cover" loading="lazy" />
            ) : (
              <span className="h-5 w-5 shrink-0 rounded-full bg-[#001F3F]" />
            )}
            <span className={`flex-1 truncate text-[11px] ${u.isCurrentUser ? "font-semibold text-amber-200" : "text-zinc-300"}`}>
              {u.name}
            </span>
            <span className="font-mono text-[11px] text-zinc-200">{Number(u.points).toLocaleString()}</span>
          </li>
        ))}
      </ol>
      {typeof data.totalUsers === "number" && (
        <p className="border-t border-[#1652F0]/20 px-3 py-1.5 text-[10px] text-zinc-500">
          {data.totalUsers.toLocaleString()} toads on the board
        </p>
      )}
    </Card>
  )
}

/* -------------------------------- lore card ------------------------------- */

export function LoreCard({ data }: { data: any }) {
  const scroll = data.scroll
  const riddle = data.riddle
  if (!scroll) return null

  return (
    <Card title={`Lore Scroll · ${data.date ?? ""}`} accent="blue">
      <div className="px-3 py-2.5">
        <p className="flex items-center gap-1.5 font-serif text-sm text-blue-200">
          <Scroll className="h-3.5 w-3.5 shrink-0" />
          {scroll.title}
        </p>
        <p className="mt-1 text-[12px] leading-relaxed text-zinc-300 text-pretty">{scroll.body}</p>
      </div>
      {riddle?.question && (
        <div className="border-t border-[#1652F0]/20 px-3 py-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">Riddle</p>
          <p className="mt-1 text-[12px] italic leading-relaxed text-zinc-300 text-pretty">{riddle.question}</p>
        </div>
      )}
    </Card>
  )
}
