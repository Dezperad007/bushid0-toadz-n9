/**
 * Wallet Activity: normalize Base transfers (Blockscout, Etherscan V2 or Alchemy) into one list.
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

const unixIso = (ts: unknown): string | null => {
  const n = Number(ts)
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null
}
const methodName = (fn: unknown): string | null => {
  if (typeof fn !== "string" || !fn) return null
  const name = fn.split("(")[0].trim()
  return name || null
}

/**
 * Etherscan V2 (chainid=8453) account txlist + tokentx + tokennfttx, merged.
 * Token and NFT transfers come first; a zero-value call that only moved tokens is not
 * listed twice. Failed transactions keep their row with status "failed".
 */
export function normalizeEtherscan(address: string, txs: any[], tokenTxs: any[], nftTxs: any[], limit = 25): ActivityItem[] {
  const me = lc(address)
  const out: ActivityItem[] = []
  const moved = new Set<string>()
  const seen = new Set<string>()
  const push = (item: ActivityItem, key: string) => {
    if (seen.has(key)) return
    seen.add(key)
    out.push(item)
  }
  for (const [list, nft] of [[tokenTxs, false], [nftTxs, true]] as const) {
    for (const t of Array.isArray(list) ? list : []) {
      if (!t?.hash) continue
      const from = lc(t.from)
      const to = lc(t.to)
      if (from !== me && to !== me) continue
      moved.add(lc(t.hash))
      const d = dir(me, from, to)
      const decimals = Number(t.tokenDecimal)
      const amount = nft ? (t.tokenValue && /^\d+$/.test(String(t.tokenValue)) ? String(t.tokenValue) : "1") : fmt(t.value, Number.isFinite(decimals) ? decimals : 18)
      push(
        {
          hash: t.hash,
          direction: d,
          asset: t.tokenSymbol || t.tokenName || (nft ? "NFT" : "token"),
          amount,
          counterparty: d === "sent" ? t.to ?? null : t.from ?? null,
          timestamp: unixIso(t.timeStamp),
          status: "ok",
          kind: nft ? "nft" : "token",
          method: methodName(t.functionName),
        },
        `${lc(t.hash)}-${nft ? "nft" : "tok"}-${lc(t.contractAddress)}-${t.tokenID ?? ""}-${d}-${t.logIndex ?? ""}`,
      )
    }
  }
  for (const t of Array.isArray(txs) ? txs : []) {
    if (!t?.hash) continue
    const from = lc(t.from)
    const to = lc(t.to)
    const value = String(t.value ?? "0")
    const hasValue = /^\d+$/.test(value) && BigInt(value) > 0n
    const failed = t.isError === "1" || t.txreceipt_status === "0"
    if (!hasValue && !failed && moved.has(lc(t.hash))) continue
    const d = dir(me, from, to || lc(t.contractAddress))
    push(
      {
        hash: t.hash,
        direction: d,
        asset: "ETH",
        amount: hasValue ? fmt(value, 18) : null,
        counterparty: d === "sent" ? (t.to || t.contractAddress || null) : t.from ?? null,
        timestamp: unixIso(t.timeStamp),
        status: failed ? "failed" : "ok",
        kind: hasValue ? "eth" : "call",
        method: methodName(t.functionName),
      },
      `${lc(t.hash)}-tx`,
    )
  }
  return sortTrim(out, limit)
}

/** Etherscan's {status, message, result}: the list, [] for "No transactions found", null on an API error. */
export function etherscanList(body: any): any[] | null {
  if (!body || typeof body !== "object") return null
  if (Array.isArray(body.result)) return body.result
  if (typeof body.message === "string" && /no (transactions|records) found/i.test(body.message)) return []
  return null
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
