/**
 * Pure on-chain claim fee verification helpers for Base mainnet (chainId 8453).
 *
 * SECURITY: Never trust decoded calldata (execute / executeBatch / handleOps) as
 * proof that ETH actually moved. Every claim fee must be proven by either:
 *   1. A confirmed direct ETH transfer (tx.to in acceptedRecipients && tx.value >= MIN_FEE_WEI), OR
 *   2. A confirmed internal ETH transfer from a trace or indexer (debug_traceTransaction
 *      callTracer with !call.error, alchemy_getAssetTransfers, Etherscan V2, or Blockscout).
 *
 * No server-only imports: tests load this file directly.
 */

export const BASE_CHAIN_ID = 8453
export const MIN_FEE_WEI = 4_500_000_000_000n // 0.0000045 ETH minimum (~$0.01)
export const MIN_FEE_ETH = 0.0000045
/** Reject historical fee txs older than 2 hours to prevent replaying old payments. */
export const MAX_FEE_TX_AGE_SECONDS = 2 * 60 * 60
/** Allow minor RPC clock skew (5 minutes). */
export const MAX_FEE_TX_FUTURE_SKEW_SECONDS = 5 * 60

/**
 * ERC-4337 EntryPoint UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, ...)
 * Works for both EntryPoint v0.6 and v0.7.
 */
export const USER_OP_EVENT_TOPIC =
  "0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f"

export function normalizeTxHash(hash: unknown): string | null {
  if (typeof hash !== "string") return null
  const trimmed = hash.trim().toLowerCase()
  return /^0x[0-9a-f]{64}$/.test(trimmed) ? trimmed : null
}

export function normalizeAddress(addr: unknown): string | null {
  if (typeof addr !== "string") return null
  const trimmed = addr.trim().toLowerCase()
  return /^0x[0-9a-f]{40}$/.test(trimmed) ? trimmed : null
}

export function parseBigIntWei(value: unknown): bigint {
  if (typeof value === "bigint") return value >= 0n ? value : 0n
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return 0n
    return BigInt(Math.floor(value))
  }
  if (typeof value === "string" && value.trim() !== "") {
    try {
      const parsed = BigInt(value.trim())
      return parsed >= 0n ? parsed : 0n
    } catch {
      return 0n
    }
  }
  return 0n
}

/**
 * Verify the transaction belongs to Base mainnet (8453 / 0x2105).
 * Some RPCs omit chainId on legacy transactions; only reject if present and wrong.
 */
export function isExpectedBaseChain(chainId: unknown): boolean {
  if (chainId === undefined || chainId === null || chainId === "") return true
  const parsed = parseBigIntWei(chainId)
  return parsed === BigInt(BASE_CHAIN_ID)
}

/**
 * Verify the fee transaction's block timestamp is fresh (not an ancient tx).
 */
export function isFeeTxFresh(
  blockTimestamp: unknown,
  nowMs = Date.now(),
  maxAgeSeconds = MAX_FEE_TX_AGE_SECONDS,
): boolean {
  const tsSeconds = Number(parseBigIntWei(blockTimestamp))
  if (!Number.isFinite(tsSeconds) || tsSeconds <= 0) return false
  const nowSeconds = Math.floor(nowMs / 1000)
  const age = nowSeconds - tsSeconds
  if (age > maxAgeSeconds) return false
  if (age < -MAX_FEE_TX_FUTURE_SKEW_SECONDS) return false
  return true
}

export type VerifiedPayment = {
  ok: true
  from: string | null
  to: string
  valueWei: bigint
}

export function verifyDirectFeePayment(
  tx: { from?: unknown; to?: unknown; value?: unknown } | null | undefined,
  acceptedRecipients: readonly string[],
  minFeeWei = MIN_FEE_WEI,
): VerifiedPayment | null {
  if (!tx) return null
  const to = normalizeAddress(tx.to)
  if (!to) return null
  const accepted = new Set(acceptedRecipients.map((a) => a.toLowerCase()))
  if (!accepted.has(to)) return null
  const valueWei = parseBigIntWei(tx.value)
  if (valueWei < minFeeWei) return null
  return {
    ok: true,
    from: normalizeAddress(tx.from),
    to,
    valueWei,
  }
}

export type TraceCallNode = {
  from?: string
  to?: string
  value?: string
  error?: string
  revertReason?: string
  calls?: TraceCallNode[]
}

/**
 * Walk a debug_traceTransaction (callTracer) tree looking for a successful
 * ETH transfer to an accepted recipient. If any parent call errored/reverted,
 * its entire subtree is ignored because EVM reverts roll back child transfers.
 */
export function findVerifiedTracePayment(
  root: TraceCallNode | null | undefined,
  acceptedRecipients: readonly string[],
  minFeeWei = MIN_FEE_WEI,
): VerifiedPayment | null {
  if (!root) return null
  const accepted = new Set(acceptedRecipients.map((a) => a.toLowerCase()))

  const walk = (call: TraceCallNode | null | undefined): VerifiedPayment | null => {
    if (!call) return null
    if (call.error || call.revertReason) return null
    const to = normalizeAddress(call.to)
    const val = parseBigIntWei(call.value)
    if (to && accepted.has(to) && val >= minFeeWei) {
      return {
        ok: true,
        from: normalizeAddress(call.from),
        to,
        valueWei: val,
      }
    }
    if (Array.isArray(call.calls)) {
      for (const child of call.calls) {
        const found = walk(child)
        if (found) return found
      }
    }
    return null
  }

  return walk(root)
}

export type AlchemyTransferItem = {
  hash?: string
  from?: string
  to?: string
  value?: number | string | null
  category?: string
  rawContract?: { value?: string | null } | null
}

/**
 * Match an alchemy_getAssetTransfers entry for the exact tx hash and recipient.
 */
export function findVerifiedAlchemyTransfer(
  transfers: readonly AlchemyTransferItem[] | null | undefined,
  expectedTxHash: string,
  acceptedRecipients: readonly string[],
  minFeeWei = MIN_FEE_WEI,
): VerifiedPayment | null {
  if (!Array.isArray(transfers) || transfers.length === 0) return null
  const targetHash = normalizeTxHash(expectedTxHash)
  if (!targetHash) return null
  const accepted = new Set(acceptedRecipients.map((a) => a.toLowerCase()))

  for (const t of transfers) {
    if (normalizeTxHash(t.hash) !== targetHash) continue
    const to = normalizeAddress(t.to)
    if (!to || !accepted.has(to)) continue

    let valueWei = 0n
    if (t.rawContract?.value) {
      valueWei = parseBigIntWei(t.rawContract.value)
    } else if (t.value !== undefined && t.value !== null) {
      const ethValue = typeof t.value === "number" ? t.value : Number.parseFloat(String(t.value))
      if (Number.isFinite(ethValue) && ethValue > 0) {
        valueWei = BigInt(Math.round(ethValue * 1e18))
      }
    }
    if (valueWei >= minFeeWei) {
      return {
        ok: true,
        from: normalizeAddress(t.from),
        to,
        valueWei,
      }
    }
  }
  return null
}

/**
 * Extract smart-account sender addresses from ERC-4337 UserOperationEvent logs.
 */
export function extractUserOpSenders(
  logs: readonly { topics?: readonly string[] }[] | null | undefined,
): string[] {
  if (!Array.isArray(logs)) return []
  const senders: string[] = []
  for (const log of logs) {
    const topics = log?.topics
    if (!Array.isArray(topics) || topics.length < 3) continue
    if (String(topics[0] || "").toLowerCase() !== USER_OP_EVENT_TOPIC) continue
    const senderTopic = String(topics[2] || "").toLowerCase()
    if (/^0x[0-9a-f]{64}$/.test(senderTopic)) {
      const addr = `0x${senderTopic.slice(-40)}`
      if (!senders.includes(addr)) senders.push(addr)
    }
  }
  return senders
}

/**
 * Verify that the claiming wallet paid the fee.
 * - For direct EOA transfers: tx.from must equal the claiming wallet.
 * - For smart-wallet / AA transfers: tx.from, tx.to (direct execute),
 *   the verified internal transfer's `from`, or an ERC-4337 UserOperationEvent
 *   `sender` in the confirmed receipt must equal the claiming wallet.
 */
export function verifyFeePayer(params: {
  claimingWallet: string
  isDirectPayment: boolean
  txFrom?: unknown
  txTo?: unknown
  receiptLogs?: readonly { topics?: readonly string[] }[] | null
  verifiedInternalFrom?: string | null
}): boolean {
  const wallet = normalizeAddress(params.claimingWallet)
  if (!wallet) return false
  const txFrom = normalizeAddress(params.txFrom)
  if (params.isDirectPayment) {
    return txFrom === wallet
  }
  if (txFrom === wallet) return true
  if (normalizeAddress(params.txTo) === wallet) return true
  if (params.verifiedInternalFrom && normalizeAddress(params.verifiedInternalFrom) === wallet) {
    return true
  }
  const userOpSenders = extractUserOpSenders(params.receiptLogs)
  return userOpSenders.includes(wallet)
}
