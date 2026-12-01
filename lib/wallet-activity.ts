/**
 * Wallet Activity: normalize Base transfers (Blockscout or Alchemy) into one list.
 * Pure (no imports) so node tests can load it.
 */

export type ActivityItem = {
  hash: string
  direction: "sent" | "received" | "self"
  asset: string
  /** Human amount (already divided by decimals), or null when unknown. */
  amount: string | null
  counterparty: string | null
  timestamp: string | null
  status: "ok" | "failed"
  kind: "eth" | "token" | "nft" | "call"
  method: string | null
}

const lc = (s: unknown) => (typeof s === "string" ? s.toLowerCase() : "")
const hashOf = (x: any): string | null => (typeof x === "string" ? x : x?.hash ?? null)

function fmt(raw: string | null | undefined, decimals: number): string | null {
  if (raw == null || !/^\d+$/.test(String(raw))) return null
  const v = BigInt(raw)
  const base = 10n ** BigInt(decimals)
  const whole = v / base
  const frac = (v % base).toString().padStart(decimals, "0").slice(0, 6).replace(/0+$/, "")
  return frac ? `${whole}.${frac}` : whole.toString()
}

function dir(me: string, from: string, to: string): ActivityItem["direction"] {
  if (from === me && to === me) return "self"
  return from === me ? "sent" : "received"
}

/** Blockscout v2 /addresses/{a}/transactions + /token-transfers. */
export function normalizeBlockscout(address: string, txs: any[], transfers: any[], limit = 25): ActivityItem[] {
  const me = lc(address)
  const out: ActivityItem[] = []
  const tokenHashes = new Set<string>()
  for (const t of transfers ?? []) {
    const hash = t.transaction_hash ?? t.tx_hash
    if (!hash) continue
    const from = lc(hashOf(t.from))
    const to = lc(hashOf(t.to))
    if (from !== me && to !== me) continue
    tokenHashes.add(lc(hash))
    const type = String(t.token?.type ?? "")
    const nft = /721|1155/.test(type)
    const decimals = Number(t.total?.decimals ?? t.token?.decimals ?? 18)
    const d = dir(me, from, to)
    out.push({
      hash,
      direction: d,
      asset: t.token?.symbol || (nft ? "NFT" : "token"),
      amount: nft ? (t.total?.value ?? "1") : fmt(t.total?.value, Number.isFinite(decimals) ? decimals : 18),
      counterparty: d === "sent" ? hashOf(t.to) : hashOf(t.from),
      timestamp: t.timestamp ?? null,
      status: "ok",
      kind: nft ? "nft" : "token",
      method: t.method ?? null,
    })
  }
  for (const t of txs ?? []) {
    if (!t.hash) continue
    const from = lc(hashOf(t.from))
    const to = lc(hashOf(t.to))
    const value = String(t.value ?? "0")
    const hasValue = /^\d+$/.test(value) && BigInt(value) > 0n
    // A plain contract call that only moved tokens is already listed above.
    if (!hasValue && tokenHashes.has(lc(t.hash))) continue
    const d = dir(me, from, to)
    out.push({
      hash: t.hash,
      direction: d,
      asset: "ETH",
      amount: hasValue ? fmt(value, 18) : null,
      counterparty: d === "sent" ? hashOf(t.to) : hashOf(t.from),
      timestamp: t.timestamp ?? null,
      status: t.status === "error" || t.result === "error" ? "failed" : "ok",
      kind: hasValue ? "eth" : "call",
      method: t.method ?? null,
    })
  }
  return sortTrim(out, limit)
}

/** alchemy_getAssetTransfers results for fromAddress + toAddress. */
export function normalizeAlchemy(address: string, transfers: any[], limit = 25): ActivityItem[] {
  const me = lc(address)
  const seen = new Set<string>()
  const out: ActivityItem[] = []
  for (const t of transfers ?? []) {
    const from = lc(t.from)
    const to = lc(t.to)
    const d = dir(me, from, to)
    const key = `${t.hash}-${d}-${t.asset}`
    if (seen.has(key)) continue
    seen.add(key)
    const nft = t.category === "erc721" || t.category === "erc1155"
    out.push({
      hash: t.hash,
      direction: d,
      asset: t.asset || (t.category === "external" ? "ETH" : nft ? "NFT" : "token"),
      amount: t.value != null ? String(t.value) : null,
      counterparty: d === "sent" ? t.to ?? null : t.from ?? null,
      timestamp: t.metadata?.blockTimestamp ?? null,
      status: "ok",
      kind: t.category === "external" ? "eth" : nft ? "nft" : "token",
      method: null,
    })
  }
  return sortTrim(out, limit)
}

function sortTrim(items: ActivityItem[], limit: number): ActivityItem[] {
  return items.sort((a, b) => (b.timestamp ?? "").localeCompare(a.timestamp ?? "")).slice(0, limit)
}

/** "2h ago" style label (falls back to the date). */
export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return ""
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ""
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`
  return new Date(t).toISOString().slice(0, 10)
}
