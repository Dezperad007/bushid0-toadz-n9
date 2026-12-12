/**
 * Client-side signing rails shared by every swap surface in the toad agent.
 *
 * Every guard here exists so a user can never sign something other than what
 * the UI showed them:
 *   - the provider must be on Base (8453) before any tx is sent
 *   - the provider's active account must equal the wallet the UI is showing
 *   - quantities are hex-encoded (wallets reject decimal strings)
 *   - approvals from /api/swap/build are exact-amount, never unlimited
 *   - swap target and approval spender must be the pinned KyberSwap router
 *   - a build more than ~1% worse than the shown quote is re-shown, never signed
 *
 * The server only ever returns UNSIGNED calldata. No private key exists here.
 */

import { compareBuildToShown, validateSwapTxs, type ImpactLevel } from "./swap-limits"
import { appendBuilderAttribution, DATA_SUFFIX_CAPABILITY } from "./builder-code"

export const BASE_CHAIN_ID_HEX = "0x2105"
export const BASE_CHAIN_ID = 8453

export type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] | object }) => Promise<any>
}

export type UnsignedTx = { to: string; data: string; value?: string; gas?: string; kind?: string }

type MiniAppSdk = { wallet?: { getEthereumProvider?: () => Promise<any> } } | null | undefined

/**
 * The provider for the wallet the user actually connected (Farcaster, Coinbase Smart
 * Wallet, Base App, or a specific EIP-6963 browser wallet). Signing with any other
 * provider would let a different extension answer for the address the UI is showing.
 */
export async function getSigningProvider(sdk: MiniAppSdk): Promise<Eip1193Provider | null> {
  if (typeof window === "undefined") return null
  const { getActiveProvider } = await import("./wallet-providers")
  const p = await getActiveProvider(sdk)
  return p?.request ? p : null
}

/** True when a provider that can sign is reachable (does not prompt). */
export async function hasSigningProvider(sdk: MiniAppSdk): Promise<boolean> {
  return (await getSigningProvider(sdk)) !== null
}

export function toHexQuantity(value?: string | number | bigint | null): string {
  if (value === undefined || value === null || value === "" || value === "0" || value === 0) return "0x0"
  if (typeof value === "string" && value.startsWith("0x")) return value
  return `0x${BigInt(value).toString(16)}`
}

export function isUserRejection(err: unknown): boolean {
  const e = err as { code?: number; message?: string } | undefined
  if (e?.code === 4001) return true
  return /reject|denied|cancell?ed|user refused|user closed/i.test(e?.message ?? "")
}

export function shortAddress(addr: string): string {
  return addr.length > 12 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr
}

/** Switch the wallet to Base, adding the network if the wallet has never seen it. */
export async function ensureBaseChain(provider: Eip1193Provider): Promise<void> {
  let current: string | null = null
  try {
    current = await provider.request({ method: "eth_chainId" })
  } catch {
    /* some mini-app providers don't expose eth_chainId; they are Base-only */
  }
  if (!current || current.toLowerCase() === BASE_CHAIN_ID_HEX) return

  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: BASE_CHAIN_ID_HEX }] })
  } catch (err) {
    const code = (err as { code?: number })?.code
    if (code === 4902) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: BASE_CHAIN_ID_HEX,
            chainName: "Base",
            nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
            rpcUrls: ["https://mainnet.base.org"],
            blockExplorerUrls: ["https://basescan.org"],
          },
        ],
      })
    } else if (isUserRejection(err)) {
      throw new Error("Switch your wallet to Base to continue.")
    } else {
      throw new Error("This wallet is not on Base. Switch networks and try again.")
    }
  }

  const after: string = await provider.request({ method: "eth_chainId" }).catch(() => BASE_CHAIN_ID_HEX)
  if (after.toLowerCase() !== BASE_CHAIN_ID_HEX) {
    throw new Error("Wallet is still not on Base. Switch networks and try again.")
  }
}

/**
 * Make sure the account that will sign is the wallet the UI is showing.
 * Prevents a swap from silently draining a different account.
 */
export async function assertActiveAccount(provider: Eip1193Provider, expected: string): Promise<string> {
  let accounts: string[] = []
  try {
    accounts = await provider.request({ method: "eth_accounts" })
  } catch {
    accounts = []
  }
  if (!accounts?.length) {
    accounts = await provider.request({ method: "eth_requestAccounts" })
  }
  const active = accounts?.[0]
  if (!active) throw new Error("No account is unlocked in your wallet.")
  // Wallets can sign from any account they've exposed to the site (`from` selects it),
  // so the expected address only has to be among them — not necessarily first.
  const match = accounts.find((a) => a.toLowerCase() === expected.toLowerCase())
  if (!match) {
    throw new Error(
      `Your wallet is signed in as ${shortAddress(active)}, but this pond belongs to ${shortAddress(expected)}. Switch accounts in your wallet and try again.`,
    )
  }
  return match
}

/** Run every preflight guard once; returns a provider that is safe to send with. */
export async function prepareSigner(sdk: MiniAppSdk, wallet: string): Promise<Eip1193Provider> {
  const provider = await getSigningProvider(sdk)
  if (!provider) {
    throw new Error("No signing wallet found. Open this app inside your wallet, Base App, or Farcaster to trade.")
  }
  await ensureBaseChain(provider)
  await assertActiveAccount(provider, wallet)
  return provider
}

export type SendPhase = "approving" | "signing"

/**
 * Sign an ordered list of unsigned txs (optional exact approval, then swap).
 * Resolves with the LAST hash (the swap itself).
 */
export async function sendSequential(
  provider: Eip1193Provider,
  wallet: string,
  txs: UnsignedTx[],
  onPhase?: (phase: SendPhase, index: number) => void,
): Promise<string> {
  if (!txs.length) throw new Error("Nothing to sign.")
  let hash = ""
  for (let i = 0; i < txs.length; i++) {
    const tx = txs[i]
    const isApproval = tx.kind === "approve" || (txs.length > 1 && i === 0)
    onPhase?.(isApproval ? "approving" : "signing", i)

    hash = await provider.request({
      method: "eth_sendTransaction",
      params: [
        {
          from: wallet,
          to: tx.to,
          // Base Builder Code (ERC-8021): contract calls only; empty data stays empty.
          data: appendBuilderAttribution(tx.data),
          value: toHexQuantity(tx.value),
          ...(tx.gas ? { gas: toHexQuantity(tx.gas) } : {}),
        },
      ],
    })

    // Let the approval land before the swap tries to spend it.
    if (isApproval) await waitForApproval(provider, wallet, tx, hash)
  }
  return hash
}

/**
 * Wait until an approval is actually usable: its receipt is (pre)confirmed, or
 * the router's allowance reads back high enough. Throws if the approval
 * reverted. Smart wallets can return a UserOperation hash that never gets a
 * receipt, so after ~20s we proceed (the swap then fails safely on-chain if the
 * allowance is still missing; nothing is lost but gas).
 */
export async function waitForApproval(
  provider: Eip1193Provider,
  owner: string,
  tx: UnsignedTx,
  hash: string,
  opts: { intervalMs?: number; maxPolls?: number } = {},
): Promise<"confirmed" | "allowance" | "timeout"> {
  const { intervalMs = 500, maxPolls = 40 } = opts
  const data = (tx.data ?? "").toLowerCase()
  const spender = data.length >= 138 ? "0x" + data.slice(34, 74) : null
  const amount = data.length >= 138 ? BigInt("0x" + data.slice(74, 138)) : null
  const allowanceCall =
    spender && amount !== null
      ? "0xdd62ed3e" + owner.toLowerCase().replace(/^0x/, "").padStart(64, "0") + spender.replace(/^0x/, "").padStart(64, "0")
      : null
  for (let i = 0; i < maxPolls; i++) {
    try {
      const r = await fetch(`/api/swap/status?hash=${hash}`, { cache: "no-store" })
      const s = await r.json()
      if (s.status === "preconfirmed" || s.status === "confirmed") return "confirmed"
      if (s.status === "reverted") throw new Error("The approval failed on-chain, so the swap was not sent.")
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("The approval failed")) throw e
    }
    if (allowanceCall && amount !== null) {
      try {
        const out: string = await provider.request({ method: "eth_call", params: [{ to: tx.to, data: allowanceCall }, "latest"] })
        if (typeof out === "string" && out.startsWith("0x") && out.length > 2 && BigInt(out) >= amount) return "allowance"
      } catch {
        /* some mini-app providers don't serve eth_call */
      }
    }
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  return "timeout"
}

export type BuildResponse = {
  txs: UnsignedTx[]
  needsApproval: boolean
  router: string
  amountIn: string
  amountOut: string
  amountOutFormatted: string | null
  minAmountOut: string
  minAmountOutFormatted: string | null
  slippageBps: number
  fresh: {
    buyAmount: string
    buyUsd: number
    sellUsd: number
    priceImpactPct: number | null
    priceImpactSource: "router" | "spot" | null
    impactLevel: ImpactLevel
    rate: string
    warnings: string[]
  } | null
}

export type CheckedBuild =
  | { kind: "ok"; build: BuildResponse }
  | { kind: "requote"; build: BuildResponse; worseBps: number }

/**
 * Fetch unsigned calldata and check it BEFORE anything reaches the wallet:
 *  - every tx targets / approves only the pinned KyberSwap router (else throws)
 *  - the router's fresh output is no more than ~1% below what the user was shown;
 *    if it is, returns { kind: "requote" } so the UI re-shows the new numbers.
 */
export async function buildCheckedSwap(params: {
  wallet: string
  sellToken: string
  buyToken: string
  amount: string
  slippageBps: number
  shownOutRaw: string | null | undefined
  sellAmountRaw?: string | null
}): Promise<CheckedBuild> {
  const res = await fetch("/api/swap/build", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      wallet: params.wallet,
      sellToken: params.sellToken,
      buyToken: params.buyToken,
      amount: params.amount,
      slippageBps: params.slippageBps,
    }),
  })
  const build = (await res.json()) as BuildResponse & { error?: string; message?: string }
  if (!res.ok || build.error) throw new Error(build.message || build.error || "Could not build the swap.")
  const unsafe = validateSwapTxs(build.txs, {
    sellToken: params.sellToken,
    amountInRaw: params.sellAmountRaw || build.amountIn,
  })
  if (unsafe) throw new Error(unsafe)
  const cmp = compareBuildToShown(params.shownOutRaw, build.amountOut)
  return cmp.ok ? { kind: "ok", build } : { kind: "requote", build, worseBps: cmp.worseBps }
}

/**
 * EIP-5792 atomic batching. Coinbase Smart Wallet, Base App, and the Farcaster
 * wallet all answer `wallet_sendCalls`, so a multi-token sweep can be ONE
 * signature. We probe capabilities first and never assume support.
 */
export async function supportsBatchCalls(provider: Eip1193Provider, wallet: string): Promise<boolean> {
  try {
    const caps = await provider.request({ method: "wallet_getCapabilities", params: [wallet] })
    const forBase = caps?.[BASE_CHAIN_ID_HEX] ?? caps?.[String(BASE_CHAIN_ID)] ?? caps?.["0x2105"]
    if (forBase?.atomicBatch?.supported === true) return true
    if (forBase?.atomic?.status === "supported" || forBase?.atomic?.status === "ready") return true
    // Some wallets return capabilities but omit the atomic key; treat as unsupported.
    return false
  } catch {
    return false
  }
}

export type BatchOutcome =
  | { status: "confirmed"; hashes: string[] }
  | { status: "reverted"; hashes: string[] }
  | { status: "timeout"; hashes: string[] }

/**
 * Send every tx as ONE wallet_sendCalls bundle and resolve the call-bundle id.
 * Throws the wallet's rejection error untouched so `isUserRejection` works.
 */
export async function sendBatch(provider: Eip1193Provider, wallet: string, txs: UnsignedTx[]): Promise<string> {
  if (!txs.length) throw new Error("Nothing to sign.")
  const calls = txs.map((tx) => ({
    to: tx.to,
    data: tx.data,
    value: toHexQuantity(tx.value),
  }))
  // Base Builder Code (ERC-8021): the wallet appends the suffix; wallets that do not know the capability skip it.
  const hasContractCall = calls.some((c) => !!c.data && c.data !== "0x")
  const res = await provider.request({
    method: "wallet_sendCalls",
    params: [
      {
        version: "2.0.0",
        chainId: BASE_CHAIN_ID_HEX,
        from: wallet,
        atomicRequired: true,
        calls,
        ...(hasContractCall ? { capabilities: DATA_SUFFIX_CAPABILITY } : {}),
      },
    ],
  })
  // v1 wallets return the id string directly; v2 wallets return { id }.
  const id = typeof res === "string" ? res : res?.id
  if (!id) throw new Error("Wallet did not return a batch id.")
  return id
}

/**
 * Poll wallet_getCallsStatus until the bundle is final.
 * EIP-5792 status codes: 100 pending, 200 confirmed, 4xx/5xx failure.
 */
export async function waitForBatch(
  provider: Eip1193Provider,
  id: string,
  opts: { intervalMs?: number; maxPolls?: number } = {},
): Promise<BatchOutcome> {
  const { intervalMs = 1000, maxPolls = 60 } = opts
  let hashes: string[] = []
  for (let i = 0; i < maxPolls; i++) {
    try {
      const s = await provider.request({ method: "wallet_getCallsStatus", params: [id] })
      const receipts: Array<{ transactionHash?: string; status?: string }> = s?.receipts ?? []
      hashes = receipts.map((r) => r.transactionHash).filter(Boolean) as string[]
      const code: number | string | undefined = s?.status
      if (code === 200 || code === "CONFIRMED") {
        const anyRevert = receipts.some((r) => r.status === "0x0")
        return { status: anyRevert ? "reverted" : "confirmed", hashes }
      }
      if (typeof code === "number" && code >= 400) return { status: "reverted", hashes }
      if (code === "FAILED" || code === "REVERTED") return { status: "reverted", hashes }
    } catch {
      /* keep polling */
    }
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  return { status: "timeout", hashes }
}

/**
 * Poll /api/swap/status until the tx is (pre)confirmed, reverted, or we give up.
 *
 * "reverted" is only returned for a mined receipt with status 0x0. A tx that is
 * still propagating stays "pending" and eventually resolves to "timeout", which
 * callers must treat as "submitted, not yet seen" — never as a failure.
 */
export async function waitForSwap(
  hash: string,
  opts: { intervalMs?: number; maxPolls?: number } = {},
): Promise<"confirmed" | "reverted" | "timeout"> {
  const { intervalMs = 750, maxPolls = 60 } = opts
  for (let i = 0; i < maxPolls; i++) {
    try {
      const r = await fetch(`/api/swap/status?hash=${hash}`, { cache: "no-store" })
      const s = await r.json()
      if (s.status === "preconfirmed" || s.status === "confirmed") return "confirmed"
      if (s.status === "reverted") return "reverted"
    } catch {
      /* keep polling */
    }
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  return "timeout"
}

/**
 * Fetch a chain-verified wallet inventory, bypassing every cache layer. Use
 * right after a swap so the sold token disappears (and the bought one appears)
 * without waiting for the indexer.
 */
export async function fetchFreshWalletTokens<T = unknown>(wallet: string): Promise<T> {
  const res = await fetch(`/api/wallet/tokens?address=${wallet}&fresh=1`, { cache: "no-store" })
  return res.json() as Promise<T>
}
