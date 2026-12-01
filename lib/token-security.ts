/**
 * Contract security scan via GoPlus (free public endpoint, no API key).
 * Flags honeypots, buy/sell taxes, sell restrictions and owner powers.
 * Server-only; cached 30 min; fails open (null = scan unavailable), so it can
 * only ever ADD warnings, never block a trade on its own.
 */
// Inlined (no imports) so this module also loads under plain `node --test`.
const NATIVE_ETH = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'

export type TokenSecurity = {
  source: 'goplus'
  honeypot: boolean
  buyTaxPct: number | null
  sellTaxPct: number | null
  cannotSellAll: boolean
  /** Short, user-facing warnings. Phrased so lib/token-trust DANGER/CAUTION patterns pick them up. */
  warnings: string[]
}

const TTL = 30 * 60_000
const cache = new Map<string, { at: number; v: TokenSecurity | null }>()

const flag = (v: unknown) => v === '1' || v === 1
const pct = (v: unknown): number | null => {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n * 100 : null
}

/** Pure: turn a GoPlus result row into our shape (exported for tests). */
export function parseGoPlus(row: Record<string, unknown> | null | undefined): TokenSecurity | null {
  if (!row || typeof row !== 'object') return null
  const buyTaxPct = pct(row.buy_tax)
  const sellTaxPct = pct(row.sell_tax)
  const s: TokenSecurity = {
    source: 'goplus',
    honeypot: flag(row.is_honeypot),
    buyTaxPct,
    sellTaxPct,
    cannotSellAll: flag(row.cannot_sell_all),
    warnings: [],
  }
  const w = s.warnings
  if (s.honeypot) w.push('Security scan: likely honeypot. You may not be able to sell.')
  if (sellTaxPct !== null && sellTaxPct >= 10) w.push(`Security scan: high sell tax (${sellTaxPct.toFixed(1)}%).`)
  else if (sellTaxPct !== null && sellTaxPct > 0) w.push(`Security scan: ${sellTaxPct.toFixed(1)}% sell tax on transfers.`)
  if (buyTaxPct !== null && buyTaxPct >= 10) w.push(`Security scan: high buy tax (${buyTaxPct.toFixed(1)}%).`)
  else if (buyTaxPct !== null && buyTaxPct > 0) w.push(`Security scan: ${buyTaxPct.toFixed(1)}% buy tax on transfers.`)
  if (s.cannotSellAll) w.push('Security scan: holders cannot sell their full balance.')
  if (flag(row.transfer_pausable)) w.push('Security scan: the owner can pause transfers.')
  if (flag(row.owner_change_balance)) w.push('Security scan: the owner can change balances (scam risk).')
  if (flag(row.slippage_modifiable)) w.push('Security scan: the owner can change the token tax.')
  if (flag(row.is_blacklisted)) w.push('Security scan: the contract can blacklist wallets.')
  if (flag(row.hidden_owner)) w.push('Security scan: the contract has a hidden owner.')
  return s
}

export async function getTokenSecurity(address: string): Promise<TokenSecurity | null> {
  const a = address.toLowerCase()
  if (!/^0x[0-9a-f]{40}$/.test(a) || a === NATIVE_ETH.toLowerCase()) return null
  const hit = cache.get(a)
  if (hit && Date.now() - hit.at < TTL) return hit.v
  let v: TokenSecurity | null = null
  try {
    const r = await fetch(`https://api.gopluslabs.io/api/v1/token_security/8453?contract_addresses=${a}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    })
    if (r.ok) {
      const d = await r.json()
      const row = d?.result?.[a] ?? (d?.result ? Object.values(d.result)[0] : null)
      v = parseGoPlus(row as Record<string, unknown> | null)
    }
  } catch {
    v = null
  }
  // Only cache real answers; a failed scan retries next time.
  if (v) cache.set(a, { at: Date.now(), v })
  return v
}
