/**
 * Hard per-call ceiling for /api/token-distribution, in whole tokens.
 *
 * Same numbers as the claim per-claim token caps (lib/claim-price-safety.ts),
 * which are ~10x the largest live claim. Largest live payouts in token_claims
 * (2026-12-03): TOBY 41,666,667 / TABOSHI 0.0082 / PATIENCE 0.0458 /
 * BUSHID0TOADZ7 123,075, all well under these ceilings. Claims themselves go
 * through /api/auth/claim and never call this route.
 */
// Kept identical to DEFAULT_MAX_TOKENS_PER_CLAIM (a test enforces this); not
// imported so this module stays dependency-free.
export const TOKEN_DISTRIBUTION_MAX_TOKENS: Readonly<Record<string, number>> = Object.freeze({
  TOBY: 125_000_000,
  TABOSHI: 0.1,
  PATIENCE: 0.5,
  BUSHID0TOADZ7: 850_000,
})

export type DistributionCheck =
  | { ok: true; symbol: string; amount: number; recipient: string }
  | { ok: false; status: number; error: string }

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/

/** Validates a token-distribution request body. No defaults, no random token. */
export function validateDistributionRequest(body: unknown, knownSymbols: readonly string[]): DistributionCheck {
  if (!body || typeof body !== "object") return { ok: false, status: 400, error: "Invalid request body" }
  const b = body as Record<string, unknown>
  const symbol = typeof b.tokenSymbol === "string" ? b.tokenSymbol.trim().toUpperCase() : ""
  if (!symbol || !knownSymbols.includes(symbol)) return { ok: false, status: 400, error: "tokenSymbol must be one of " + knownSymbols.join(", ") }
  const recipient = typeof b.recipientAddress === "string" ? b.recipientAddress.trim() : ""
  if (!ADDRESS_RE.test(recipient) || /^0x0{40}$/i.test(recipient)) return { ok: false, status: 400, error: "Invalid recipient address" }
  const amount = b.tokenAmount
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return { ok: false, status: 400, error: "tokenAmount must be a positive number" }
  }
  if (/e/i.test(String(amount))) return { ok: false, status: 400, error: "tokenAmount is out of range" }
  const cap = TOKEN_DISTRIBUTION_MAX_TOKENS[symbol]
  if (cap === undefined) return { ok: false, status: 400, error: `No ceiling configured for ${symbol}` }
  if (amount > cap) return { ok: false, status: 400, error: `tokenAmount is over the ${cap} ${symbol} per-call ceiling` }
  return { ok: true, symbol, amount, recipient }
}
