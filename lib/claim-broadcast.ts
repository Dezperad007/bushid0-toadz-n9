/**
 * Idempotent broadcast of ONE already-signed payout transaction.
 *
 * The signed tx is never re-signed and never given a new nonce. It may be sent
 * to several RPC providers, but only the identical bytes (same hash), and only
 * after checking by hash whether an earlier attempt already reached the chain
 * or the mempool. The caller learns one of three outcomes:
 *
 *  - "broadcast": a node accepted it, or it is already known / mined. Points
 *                 must stay reserved; poll the receipt.
 *  - "rejected":  every node answered with a definitive rejection and the hash
 *                 is not known anywhere, so the tx can never land. Safe to
 *                 restore points and release the fee reservation.
 *  - "unknown":   at least one attempt had no definitive answer (timeout,
 *                 network error, garbled response) and the hash was not found.
 *                 The tx MIGHT still land: keep points reserved and treat it as
 *                 pending (reconcile later). Never restore on "unknown".
 */
export type BroadcastStatus = "broadcast" | "rejected" | "unknown"

export interface BroadcastOutcome {
  status: BroadcastStatus
  txHash: string
  attempts: { rpc: number; result: "accepted" | "known" | "rejected" | "ambiguous"; detail?: string }[]
}

type FetchLike = (url: string, init: any) => Promise<{ json(): Promise<any> }>

/** Node errors meaning "this exact tx (or this nonce) is already in the pool or mined". */
const KNOWN_RE = /already known|known transaction|already imported|already exists|tx already in mempool/i
/** Errors that only make sense if a tx with this nonce exists; check by hash. */
const NONCE_RE = /nonce too low|replacement transaction underpriced|nonce has already been used|already been used/i

async function rpc(fetchImpl: FetchLike, url: string, method: string, params: unknown[], timeoutMs: number) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    })
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

/** True if any RPC can see the tx (pending or mined). null = nobody answered. */
export async function isTxKnown(
  txHash: string,
  rpcUrls: string[],
  opts: { fetchImpl?: FetchLike; timeoutMs?: number; maxAnswers?: number } = {},
): Promise<boolean | null> {
  const fetchImpl = opts.fetchImpl ?? (fetch as unknown as FetchLike)
  const timeoutMs = opts.timeoutMs ?? 3_000
  const maxAnswers = opts.maxAnswers ?? 2
  let answers = 0
  for (const url of rpcUrls) {
    if (answers >= maxAnswers) break
    try {
      // eth_getTransactionByHash covers both mempool and mined txs.
      const j = await rpc(fetchImpl, url, "eth_getTransactionByHash", [txHash], timeoutMs)
      if (j && "result" in j && !j.error) {
        answers++
        if (j.result) return true
      }
    } catch {
      /* try next */
    }
  }
  return answers > 0 ? false : null
}

export async function broadcastSignedTx(params: {
  signedTx: string
  txHash: string
  rpcUrls: string[]
  fetchImpl?: FetchLike
  timeoutMs?: number
  /** Absolute epoch ms after which no further send is attempted. */
  deadline?: number
}): Promise<BroadcastOutcome> {
  const fetchImpl = params.fetchImpl ?? (fetch as unknown as FetchLike)
  const timeoutMs = params.timeoutMs ?? 6_000
  const deadline = params.deadline ?? Number.POSITIVE_INFINITY
  const txHash = params.txHash.toLowerCase()
  const attempts: BroadcastOutcome["attempts"] = []
  let ambiguous = false

  for (let i = 0; i < params.rpcUrls.length; i++) {
    if (i > 0 && Date.now() > deadline) {
      ambiguous = ambiguous || attempts.some((a) => a.result === "ambiguous")
      break
    }
    // Before any RE-send, look the hash up: an earlier attempt may have landed.
    if (i > 0) {
      const known = await isTxKnown(txHash, params.rpcUrls, { fetchImpl })
      if (known) return { status: "broadcast", txHash, attempts }
    }
    try {
      const j = await rpc(fetchImpl, params.rpcUrls[i], "eth_sendRawTransaction", [params.signedTx], timeoutMs)
      if (j && typeof j.result === "string" && !j.error) {
        if (j.result.toLowerCase() !== txHash) {
          // A node returning a different hash is not trustworthy; check by our hash.
          ambiguous = true
          attempts.push({ rpc: i, result: "ambiguous", detail: "hash mismatch" })
          continue
        }
        attempts.push({ rpc: i, result: "accepted" })
        return { status: "broadcast", txHash, attempts }
      }
      const msg = String(j?.error?.message ?? "no result")
      if (KNOWN_RE.test(msg)) {
        attempts.push({ rpc: i, result: "known", detail: msg.slice(0, 120) })
        return { status: "broadcast", txHash, attempts }
      }
      if (NONCE_RE.test(msg)) {
        // Our tx may be the one holding this nonce: decide by hash below.
        attempts.push({ rpc: i, result: "rejected", detail: msg.slice(0, 120) })
        const known = await isTxKnown(txHash, params.rpcUrls, { fetchImpl })
        if (known) return { status: "broadcast", txHash, attempts }
        if (known === null) ambiguous = true
        continue
      }
      if (!j || !j.error) {
        ambiguous = true
        attempts.push({ rpc: i, result: "ambiguous", detail: "malformed response" })
        continue
      }
      attempts.push({ rpc: i, result: "rejected", detail: msg.slice(0, 120) })
    } catch (e: any) {
      // Timeout / network error: the node may have accepted it before failing.
      ambiguous = true
      attempts.push({ rpc: i, result: "ambiguous", detail: String(e?.name || e?.message || "error").slice(0, 60) })
    }
  }

  const known = await isTxKnown(txHash, params.rpcUrls, { fetchImpl })
  if (known) return { status: "broadcast", txHash, attempts }
  if (ambiguous || known === null) return { status: "unknown", txHash, attempts }
  return { status: "rejected", txHash, attempts }
}
