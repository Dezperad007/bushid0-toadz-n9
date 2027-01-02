import crypto from "node:crypto"

/**
 * Signed, single-use Super Toby game session tokens.
 *
 * Issued by POST /api/game-stats { action: "start" } and bound to the
 * authenticated FID, optional wallet address, server-side sessionId, and
 * server-side start timestamp. Verified on score submission alongside the
 * atomic single-use game_session row in Supabase.
 *
 * No Next.js/server-only imports: tests load this file directly.
 */

export type GameSessionTokenPayload = {
  v: 1
  sessionId: string
  fid: number
  wallet: string | null
  startedAtMs: number
}

export type VerifyGameSessionResult =
  | { ok: true; payload: GameSessionTokenPayload }
  | { ok: false; reason: "missing" | "malformed" | "bad_signature" | "fid_mismatch" | "wallet_mismatch" }

function resolveSecret(override?: string): string {
  const secret =
    override ||
    process.env.GAME_SESSION_SECRET ||
    process.env.WALLET_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  if (secret) return secret
  if (process.env.NODE_ENV === "production") {
    throw new Error("GAME_SESSION_SECRET (or WALLET_SESSION_SECRET) must be configured in production")
  }
  return "dev-only-bushido-game-session-secret"
}

function hmacB64Url(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url")
}

export function signGameSessionToken(
  input: {
    sessionId: string
    fid: number
    wallet?: string | null
    startedAtMs: number
  },
  secretOverride?: string,
): string {
  const payload: GameSessionTokenPayload = {
    v: 1,
    sessionId: input.sessionId,
    fid: input.fid,
    wallet: input.wallet ? input.wallet.toLowerCase() : null,
    startedAtMs: Math.floor(input.startedAtMs),
  }
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")
  const sig = hmacB64Url(encoded, resolveSecret(secretOverride))
  return `${encoded}.${sig}`
}

export function verifyGameSessionToken(
  token: unknown,
  expected: { fid: number; wallet?: string | null },
  secretOverride?: string,
): VerifyGameSessionResult {
  if (typeof token !== "string" || !token.trim()) {
    return { ok: false, reason: "missing" }
  }
  const parts = token.trim().split(".")
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: "malformed" }
  }
  const [encoded, sig] = parts
  const expectedSig = hmacB64Url(encoded, resolveSecret(secretOverride))
  const sigBuf = Buffer.from(sig, "utf8")
  const expectedBuf = Buffer.from(expectedSig, "utf8")
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { ok: false, reason: "bad_signature" }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"))
  } catch {
    return { ok: false, reason: "malformed" }
  }
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, reason: "malformed" }
  }
  const p = parsed as Record<string, unknown>
  if (
    p.v !== 1 ||
    typeof p.sessionId !== "string" ||
    !p.sessionId ||
    typeof p.fid !== "number" ||
    !Number.isInteger(p.fid) ||
    typeof p.startedAtMs !== "number" ||
    !Number.isFinite(p.startedAtMs) ||
    (p.wallet !== null && typeof p.wallet !== "string")
  ) {
    return { ok: false, reason: "malformed" }
  }

  if (p.fid !== expected.fid) {
    return { ok: false, reason: "fid_mismatch" }
  }
  const expectedWallet = expected.wallet ? expected.wallet.toLowerCase() : null
  if (p.wallet && expectedWallet && p.wallet.toLowerCase() !== expectedWallet) {
    return { ok: false, reason: "wallet_mismatch" }
  }

  return {
    ok: true,
    payload: {
      v: 1,
      sessionId: p.sessionId,
      fid: p.fid,
      wallet: p.wallet ? p.wallet.toLowerCase() : null,
      startedAtMs: p.startedAtMs,
    },
  }
}
