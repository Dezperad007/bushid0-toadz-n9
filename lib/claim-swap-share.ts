import { formatUnits, getTokenByAddress } from "@/lib/base-tokens"
import type { BuildResponse, Eip1193Provider } from "@/lib/wallet-tx"

export type ClaimSwapShare = { symbol: string; amount: number; usd: number }

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"

function numeric(value: unknown): number {
  const n = Number(String(value ?? "").replace(/,/g, ""))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Read-only display data for sharing a confirmed post-claim swap. */
export async function claimSwapShare(
  provider: Eip1193Provider,
  txHash: string,
  wallet: string,
  buy: { symbol: string; address: string; decimals: number; amount: string; usd: number },
  build: BuildResponse,
): Promise<ClaimSwapShare | null> {
  let receipt: any = null
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    receipt = await Promise.race([
      provider.request({ method: "eth_getTransactionReceipt", params: [txHash] }),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), 2500) }),
    ])
  } catch {
    // Some wallets cannot read receipts; use the signed transaction's quote below.
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (receipt?.status === "0x0") return null

  let received = 0n
  try {
    const owner = "0x" + wallet.toLowerCase().replace(/^0x/, "").padStart(64, "0")
    for (const log of receipt?.logs ?? []) {
      if (String(log.address ?? "").toLowerCase() !== buy.address.toLowerCase()) continue
      const topics = log.topics ?? []
      if (topics.length !== 3 || String(topics[0]).toLowerCase() !== TRANSFER) continue
      if (String(topics[2]).toLowerCase() === owner) received += BigInt(log.data)
      if (String(topics[1]).toLowerCase() === owner) received -= BigInt(log.data)
    }
  } catch {
    received = 0n
  }

  const quoted = numeric(build.amountOutFormatted) || numeric(build.fresh?.buyAmount) || numeric(buy.amount)
  let builtAmount = quoted
  try {
    if (build.amountOut != null) builtAmount = Number(formatUnits(build.amountOut, buy.decimals, buy.decimals)) || quoted
  } catch {
    // Keep the formatted amount.
  }
  const amount = received > 0n ? Number(formatUnits(received, buy.decimals, buy.decimals)) : builtAmount
  if (!(amount > 0)) return null

  // Value the destination token, never the original claim's marking.
  const freshUsd = numeric(build.fresh?.buyUsd)
  const freshAmount = numeric(build.fresh?.buyAmount)
  const initialUsd = numeric(buy.usd)
  const initialAmount = numeric(buy.amount)
  const unitUsd = freshUsd && (freshAmount || builtAmount)
    ? freshUsd / (freshAmount || builtAmount)
    : initialUsd && initialAmount ? initialUsd / initialAmount : 0

  return {
    symbol: getTokenByAddress(buy.address)?.symbol ?? buy.symbol,
    amount,
    usd: amount * unitUsd,
  }
}
