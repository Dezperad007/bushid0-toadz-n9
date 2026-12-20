import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { getVerifiedIdentity } from "@/lib/verified-identity"
import { checkClaimCaps, claimPriceConfig } from "@/lib/claim-price-safety"
import type { SIWEMessage } from "@/lib/siwe-utils"
import { createClient } from "@supabase/supabase-js"
import { pointsDatabase } from "@/lib/database"
import { ethers } from "ethers"
import { isWalletBlocked } from "@/lib/wallet-blocklist"
import { resolveWalletFid } from "@/lib/resolve-wallet-fid"
import { canonicalPointsFid, combineLinkedWalletPoints, resolvePointsFid } from "@/lib/canonical-points-fid"
import { broadcastSignedTx } from "@/lib/claim-broadcast"
import { appendBuilderAttribution } from "@/lib/builder-code"
import { track } from "@/lib/activity-tracker"
import { targetUsdForPoints } from "@/lib/claim-payout"
import {
  checkClaimEligibility,
  getCurrentTokenPrice,
  getDistributionStock,
  selectClaimToken,
} from "@/lib/claim-eligibility"
import { serviceRoleKey } from "@/lib/supabase-service-key"

// CRITICAL: This route does on-chain work in two slow phases -- (1) verifying the
// user's fee transaction (which for Base App smart wallets requires internal-tx /
// indexer lookups that can take 20-30s) and (2) broadcasting + confirming the
// token distribution. With the default ~10s serverless limit, the function was
// being KILLED mid-distribution on mobile: the user was charged the fee client-side
// but the function died before tokens were sent. Give it the full window.
// 60s is the max allowed on Vercel's Hobby plan and is plenty: with Alchemy + the
// instant calldata decode, fee verification is fast, leaving ample time to broadcast
// and confirm the distribution tx.
export const maxDuration = 60
export const dynamic = "force-dynamic"

// Initialize Supabase client
const supabase = createClient(process.env.SUPABASE_URL!, serviceRoleKey())

const SCAM_TOKEN_ADDRESS = "0x1e358596f48420fe4cd147dcc850661632125e21" // @TronVanity88_bot

// Token config, prices, stock checks, and anti-spam rules live in
// lib/claim-eligibility.ts so the preflight endpoint (run BEFORE the user pays)
// and this route (run AFTER) enforce exactly the same rules.

/**
 * Records every claim that fails AFTER a fee tx hash was submitted -- i.e. the
 * user paid and got nothing. Those failures previously only lived in ephemeral
 * function logs; persisting them is what makes "users say they paid but got no
 * tokens" diagnosable and reconcilable.
 */
export async function POST(request: NextRequest) {
  let audit: { feeTxHash: string | null; fid: number | null; wallet: string | null } | null = null
  try {
    const peek = await request.clone().json()
    const headerFid = request.headers.get("X-User-FID")
    audit = {
      feeTxHash: typeof peek?.feeTxHash === "string" ? peek.feeTxHash : null,
      fid: headerFid ? Number.parseInt(headerFid) : peek?.userFid ? Number.parseInt(peek.userFid) : peek?.fid ? Number.parseInt(peek.fid) : null,
      wallet: peek?.recipientAddress || peek?.walletAddress || null,
    }
  } catch {
    /* body unreadable; the handler will report that itself */
  }

  const response = await handleClaim(request)

  if (audit?.feeTxHash && response.status >= 400) {
    try {
      const body = await response.clone().json().catch(() => ({}))
      await track.claimFailedAfterFee(audit.fid, audit.wallet, {
        feeTxHash: audit.feeTxHash,
        status: response.status,
        error: String(body?.error || body?.message || "unknown"),
        pointsPreserved: body?.pointsPreserved === true,
      })
    } catch {
      /* never let auditing break the response */
    }
  }
  return response
}

async function handleClaim(request: NextRequest) {
  // Track wall-clock time so the slow on-chain phases (fee verification + token
  // distribution) never run past the 60s function limit and get HARD-KILLED. A hard
  // kill skips our graceful "points preserved" path and can strand a user (lost fee,
  // or double tokens on retry). We bail gracefully a few seconds before the limit.
  const claimStart = Date.now()
  const HARD_LIMIT_MS = 60_000
  const SAFE_BAIL_MS = HARD_LIMIT_MS - 8_000 // leave 8s headroom for cleanup/response

  try {
    const __jb85 = await parseJsonBody(request)
    if (!__jb85.ok) return badJsonResponse()
    const body = __jb85.data

    let userFid: number | null = null
    let recipientAddress: string | null = null

    // === IDENTITY (verified only) ===
    // 1) Farcaster Quick Auth JWT (Authorization: Bearer, via sdk.quickAuth.fetch)
    // 2) SIWE signature for wallet-only (Base App) users
    // X-User-FID headers, body.fid and unsigned walletAddress are NOT trusted.
    // 3) SIWE wallet session cookie (signed BEFORE the fee is paid)
    const resolved = await resolvePointsFid(request)
    const identity = resolved?.identity ?? (await getVerifiedIdentity(request))
    userFid = resolved?.fid ?? (identity?.kind === "farcaster" ? identity.fid : null)
    if (identity?.kind === "wallet") {
      if (body.walletAddress && String(body.walletAddress).toLowerCase() !== identity.wallet) {
        return NextResponse.json({ error: "Signed-in wallet does not match" }, { status: 400 })
      }
      userFid = resolved?.fid ?? (await canonicalPointsFid(identity))
      recipientAddress = identity.wallet // payout only to the signed-in wallet
    } else if (userFid) {
      recipientAddress = typeof body.recipientAddress === "string" ? body.recipientAddress : null
      if (!recipientAddress && typeof body.walletAddress === "string") recipientAddress = body.walletAddress
    } else if (body.walletAddress && body.siweSignature && body.siweMessage) {
      const { verifySIWESignature, consumeSignatureNonce } = await import("@/lib/siwe-utils")
      const siweMessage = body.siweMessage as SIWEMessage
      const address = String(siweMessage?.address || "").toLowerCase()

      if (!address || address !== String(body.walletAddress).toLowerCase()) {
        return NextResponse.json({ error: "SIWE address does not match wallet" }, { status: 400 })
      }

      const verification = await verifySIWESignature(siweMessage, body.siweSignature)
      if (!verification.valid) {
        return NextResponse.json({ error: "Invalid SIWE signature" }, { status: 400 })
      }

      // Atomic replay guard (unique nonce)
      const consumed = await consumeSignatureNonce(address, siweMessage.nonce, body.siweSignature, siweMessage)
      if (consumed === "replay") {
        return NextResponse.json({ error: "Nonce has already been used" }, { status: 400 })
      }
      if (consumed !== "ok") {
        return NextResponse.json({ error: "Could not verify sign-in. Please try again." }, { status: 500 })
      }

      // Points live on the primary profile for this wallet; payout goes ONLY to the signing wallet.
      const walletFid = await resolveWalletFid(address)
      userFid = await canonicalPointsFid({ kind: "wallet", fid: walletFid, wallet: address })
      await combineLinkedWalletPoints(userFid)
      recipientAddress = address
    } else {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    // Check wallet blocklist FIRST
    if (recipientAddress && isWalletBlocked(recipientAddress)) {
      return NextResponse.json(
        {
          error: "Wallet Blocked: This address has been permanently banned from claiming tokens.",
          flagged: true,
        },
        { status: 403 },
      )
    }

    if (!userFid) {
      return NextResponse.json({ error: "FID or wallet address required" }, { status: 400 })
    }

    if (!recipientAddress) {
      return NextResponse.json(
        {
          error: "Recipient address required",
        },
        { status: 400 },
      )
    }

    // === ANTI-SPAM: account age, daily limit, FID + wallet cooldowns ===
    // Same checks the preflight already ran before the fee was paid; re-run here
    // so a direct API caller can't skip them.
    const eligibility = await checkClaimEligibility(userFid, recipientAddress)
    if (!eligibility.ok) {
      return NextResponse.json({ error: eligibility.reason }, { status: eligibility.status ?? 429 })
    }

    // === ANTI-SPAM: Check fee tx hash hasn't been used before ===
    const feeTxHash = body.feeTxHash
    if (feeTxHash) {
      const { data: existingFeeTx } = await supabase
        .from("token_claims")
        .select("id")
        .eq("fee_tx_hash", feeTxHash)
        .limit(1)

      if (existingFeeTx && existingFeeTx.length > 0) {
        return NextResponse.json(
          { error: "This fee transaction has already been used for a claim." },
          { status: 400 },
        )
      }

      // A reservation with a broadcast distribution means tokens are on their way
      // (or already landed); treat the hash as spent even if token_claims has no row yet.
      const { data: existingReservation } = await supabase
        .from("claim_fee_reservations")
        .select("status")
        .eq("fee_tx_hash", feeTxHash)
        .maybeSingle()

      if (existingReservation) {
        return NextResponse.json(
          {
            error:
              existingReservation.status === "broadcast"
                ? "Your previous claim with this fee is still settling. Check your wallet before claiming again."
                : "This fee transaction has already been used for a claim.",
          },
          { status: 409 },
        )
      }
    }
    let reservedFeeTxHash: string | null = null
    let distributionBroadcast = false
    let pointsReserved = false
    let pointsToRestore = 0
    const restorePoints = async () => {
      if (!pointsReserved || !userFid) return
      pointsReserved = false
      const { error } = await supabase.rpc("restore_claim_points", { p_fid: userFid, p_points: pointsToRestore })
      if (error) console.error(`[v0] CRITICAL: failed to restore ${pointsToRestore} points for FID ${userFid}:`, error)
    }

    try {
      const scamTokenCheckResponse = await fetch(
        `https://base.blockscout.com/api/v2/addresses/${recipientAddress}/tokens`,
        {
          headers: {
            Accept: "application/json",
          },
        },
      )

      if (scamTokenCheckResponse.ok) {
        const tokenData = await scamTokenCheckResponse.json()
        const hasScamToken = tokenData.items?.some(
          (token: any) =>
            token.token?.address?.toLowerCase() === SCAM_TOKEN_ADDRESS.toLowerCase() &&
            Number.parseFloat(token.value) > 0,
        )

        if (hasScamToken) {
          return NextResponse.json(
            {
              error: "Wallet flagged: This wallet has been identified as holding a malicious token and cannot claim.",
              flagged: true,
            },
            { status: 403 },
          )
        }
      }
    } catch (scamCheckError) {
      console.warn("[v0] Scam token check failed, proceeding with caution:", scamCheckError)
    }

    // Verify the $0.017 ETH fee was paid (feeTxHash already extracted above for dedup check)
    if (!feeTxHash) {
      return NextResponse.json(
        { error: "Claim fee transaction required." },
        { status: 400 },
      )
    }

    // Verify fee tx on-chain via raw RPC
    // NOTE: We only check the tx is confirmed (status 0x1). We do NOT check the `to` address
    // because Farcaster/Base wallets use smart contract wallets (account abstraction) which
    // route transactions through EntryPoint contracts, so feeTx.to won't match our wallet.
    try {
      // Put Alchemy FIRST (reliable, authenticated, no public rate limits). This is
      // critical for the Farcaster WEB browser, where the client can't pre-confirm
      // the tx (public RPCs are CORS-blocked) and the EOA tx can take longer to
      // propagate, so the server must reliably find the receipt itself.
      const BASE_RPCS = [
        process.env.ALCHEMY_API_KEY
          ? `https://base-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}`
          : null,
        "https://mainnet.base.org",
        "https://base.llamarpc.com",
        "https://1rpc.io/base",
      ].filter((u): u is string => !!u)

      const rpc = async (method: string, params: any[]) => {
        for (const rpcUrl of BASE_RPCS) {
          try {
            const r = await fetch(rpcUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            })
            const j = await r.json()
            if (j.error) continue // try next RPC
            return j.result
          } catch { continue }
        }
        throw new Error("All RPCs failed")
      }

      // `onchainTxHash` is what we actually verify on-chain. For plain EOAs this is
      // identical to feeTxHash. For SMART WALLETS (Farcaster mobile, Coinbase Smart
      // Wallet, EIP-7702 upgraded EOAs), the client may hand us a UserOperation hash
      // instead of a real tx hash -- that hash never resolves via
      // eth_getTransactionReceipt, which is the root cause of claims failing for
      // those users. We resolve it to the real tx hash via the bundler below.
      let onchainTxHash: string = feeTxHash

      // Resolve a userOp hash -> real transaction hash via the ERC-4337 bundler.
      // Alchemy serves bundler methods on the same Base mainnet endpoint.
      const resolveUserOpHash = async (): Promise<string | null> => {
        const bundlerUrl = process.env.ALCHEMY_API_KEY
          ? `https://base-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}`
          : null
        if (!bundlerUrl) return null
        const call = async (method: string, params: any[]) => {
          try {
            const r = await fetch(bundlerUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            })
            const j = await r.json()
            return j.error ? null : j.result
          } catch {
            return null
          }
        }
        // Prefer the receipt (also tells us success), fall back to byHash.
        const opReceipt = await call("eth_getUserOperationReceipt", [feeTxHash])
        if (opReceipt?.receipt?.transactionHash) return opReceipt.receipt.transactionHash
        const opByHash = await call("eth_getUserOperationByHash", [feeTxHash])
        if (opByHash?.transactionHash) return opByHash.transactionHash
        return null
      }

      // Retry receipt fetch with backoff. Widen the window to ~30s because in the
      // Farcaster web browser the fee tx can take longer to be mined/indexed.
      let feeReceipt = null
      for (let attempt = 0; attempt < 12; attempt++) {
        try {
          feeReceipt = await rpc("eth_getTransactionReceipt", [onchainTxHash])
          if (feeReceipt) break
        } catch { /* retry */ }

        // After a few misses, the hash may be a userOp hash (smart wallet). Try to
        // resolve it to the real tx hash, then continue polling with that hash.
        if (!feeReceipt && attempt === 3 && onchainTxHash === feeTxHash) {
          const resolved = await resolveUserOpHash()
          if (resolved && resolved !== feeTxHash) {
            onchainTxHash = resolved
            // Immediately try the real hash before sleeping.
            try {
              feeReceipt = await rpc("eth_getTransactionReceipt", [onchainTxHash])
              if (feeReceipt) break
            } catch { /* retry */ }
          }
        }
        await new Promise((r) => setTimeout(r, 2500))
      }

      if (!feeReceipt) {
        console.error(`[v0] Receipt never found for fee tx ${feeTxHash} (onchain ${onchainTxHash}) after retries`)
        return NextResponse.json(
          { error: "Fee transaction not confirmed yet. Please wait a moment and try claiming again." },
          { status: 400 },
        )
      }
      if (feeReceipt.status !== "0x1") {
        console.error(`[v0] Fee tx ${feeTxHash} reverted (status ${feeReceipt.status})`)
        return NextResponse.json(
          { error: "Fee transaction failed on-chain. Please try again." },
          { status: 400 },
        )
      }

      // SECURITY: Verify the fee transaction details. Use the resolved on-chain hash
      // (may differ from feeTxHash when the wallet handed us a userOp hash).
      let feeTx: any = null
      try {
        feeTx = await rpc("eth_getTransactionByHash", [onchainTxHash])
      } catch { /* continue */ }

      // CRITICAL: the client sends the fee to the DISTRIBUTION WALLET returned by
      // /api/claim-config (derived from DISTRIBUTION_WALLET_PRIVATE_KEY). We must
      // verify against that exact address — not a separate PAYMENT_RECIPIENT_ADDRESS
      // env var, which may differ and would make every claim fail. We accept either
      // address so historical payments still validate.
      let distributionWalletAddress: string | undefined
      try {
        if (process.env.DISTRIBUTION_WALLET_PRIVATE_KEY) {
          distributionWalletAddress = new ethers.Wallet(
            process.env.DISTRIBUTION_WALLET_PRIVATE_KEY,
          ).address.toLowerCase()
        }
      } catch (e) {
        console.error("[v0] Failed to derive distribution wallet address:", e)
      }

      const ACCEPTED_RECIPIENTS = [
        distributionWalletAddress,
        process.env.PAYMENT_RECIPIENT_ADDRESS?.toLowerCase(),
        process.env.DISTRIBUTION_WALLET_ADDRESS?.toLowerCase(),
      ].filter((a): a is string => !!a)

      // Primary recipient (used for guards, logging, and address-based lookups).
      const PAYMENT_RECIPIENT = distributionWalletAddress || ACCEPTED_RECIPIENTS[0]
      const isAcceptedRecipient = (addr?: string) => !!addr && ACCEPTED_RECIPIENTS.includes(addr)
      const MIN_FEE_WEI = BigInt("4500000000000") // 0.0000045 ETH minimum (~$0.01)


      if (feeTx) {
        const txTo = feeTx.to?.toLowerCase()
        const txValue = feeTx.value ? BigInt(feeTx.value) : 0n

        // SECURITY CHECK 1: For direct ETH transfers (EOA wallets, e.g. Farcaster),
        // verify recipient is an accepted payment address and value >= min fee.
        const isDirectPayment = isAcceptedRecipient(txTo) && txValue >= MIN_FEE_WEI

        // SECURITY CHECK 2: For smart contract wallets (Coinbase Smart Wallet in the
        // Base App / account abstraction), the fee reaches us via an INTERNAL call
        // from the wallet contract — the top-level tx.to is the wallet/EntryPoint and
        // a plain ETH transfer emits no logs. So we verify against Blockscout's
        // internal-transactions API, which records these internal ETH transfers.
        let hasInternalPayment = false
        // Use the resolved on-chain hash so trace / internal-tx lookups work for
        // smart wallets (the userOp hash would return nothing here).
        const txHashStr = String(onchainTxHash)
        const ALCHEMY_KEY = process.env.ALCHEMY_API_KEY
        const ALCHEMY_URL = ALCHEMY_KEY ? `https://base-mainnet.g.alchemy.com/v2/${ALCHEMY_KEY}` : null

        // PRIMARY (NO INDEXER, ZERO LAG): decode the transaction calldata we already
        // fetched. A Coinbase Smart Wallet (Base App) sends ETH via execute() or
        // executeBatch(); when routed through the ERC-4337 EntryPoint, that call is
        // nested inside handleOps(). Reading the target+value straight from calldata
        // avoids all the indexing delays/quirks that made the indexer checks unreliable.
        function checkCalldata(): boolean {
          try {
            const input: string = feeTx.input || feeTx.data || "0x"
            if (!input || input.length < 10) return false

            const swIface = new ethers.Interface([
              "function execute(address target, uint256 value, bytes data)",
              "function executeBatch((address target, uint256 value, bytes data)[] calls)",
              "function executeBatch(address[] targets, uint256[] values, bytes[] datas)",
            ])
            const epIface = new ethers.Interface([
              // EntryPoint v0.6
              "function handleOps((address sender, uint256 nonce, bytes initCode, bytes callData, uint256 callGasLimit, uint256 verificationGasLimit, uint256 preVerificationGas, uint256 maxFeePerGas, uint256 maxPriorityFeePerGas, bytes paymasterAndData, bytes signature)[] ops, address beneficiary)",
              // EntryPoint v0.7
              "function handleOps((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)[] ops, address beneficiary)",
            ])

            // Does an execute/executeBatch calldata move >= MIN_FEE to our recipient?
            const checkExecuteData = (data: string): boolean => {
              let parsed
              try {
                parsed = swIface.parseTransaction({ data })
              } catch {
                return false
              }
              if (!parsed) return false
              if (parsed.name === "execute") {
                const target = String(parsed.args[0]).toLowerCase()
                let value = 0n
                try {
                  value = BigInt(parsed.args[1])
                } catch {}
                return isAcceptedRecipient(target) && value >= MIN_FEE_WEI
              }
              if (parsed.name === "executeBatch") {
                const arg0: any = parsed.args[0]
                // Call[] shape: [{ target, value, data }, ...]
                if (Array.isArray(arg0) && arg0.length && typeof arg0[0] === "object") {
                  return arg0.some((c: any) => {
                    const target = String(c.target ?? c[0]).toLowerCase()
                    let value = 0n
                    try {
                      value = BigInt(c.value ?? c[1])
                    } catch {}
                    return isAcceptedRecipient(target) && value >= MIN_FEE_WEI
                  })
                }
                // (address[], uint256[], bytes[]) shape
                if (Array.isArray(arg0)) {
                  const targets = arg0 as any[]
                  const values = parsed.args[1] as any[]
                  return targets.some((t, i) => {
                    let value = 0n
                    try {
                      value = BigInt(values[i])
                    } catch {}
                    return isAcceptedRecipient(String(t).toLowerCase()) && value >= MIN_FEE_WEI
                  })
                }
              }
              return false
            }

            // 1) Smart wallet called directly: tx.input is execute/executeBatch.
            if (checkExecuteData(input)) {
              return true
            }

            // 2) Routed through EntryPoint: decode handleOps, then each op.callData.
            try {
              const parsed = epIface.parseTransaction({ data: input })
              if (parsed && parsed.name === "handleOps") {
                const ops = parsed.args[0] as any[]
                for (const op of ops) {
                  const callData = String(op.callData ?? op[3] ?? "0x")
                  if (callData.length >= 10 && checkExecuteData(callData)) {
                    return true
                  }
                }
              }
            } catch {
              /* not a handleOps tx */
            }

            return false
          } catch (e) {
            console.error("[v0] Calldata decode failed:", e)
            return false
          }
        }

        // PRIMARY: debug_traceTransaction (callTracer). This returns the full
        // internal call tree the moment the tx is mined — NO indexing lag — so it
        // reliably catches the value-call the smart account makes to our recipient.
        async function checkTrace(): Promise<boolean> {
          if (!ALCHEMY_URL || !PAYMENT_RECIPIENT) return false
          try {
            const res = await fetch(ALCHEMY_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "debug_traceTransaction",
                params: [txHashStr, { tracer: "callTracer" }],
              }),
            })
            if (!res.ok) return false
            const data = await res.json()
            const root = data?.result
            if (!root) return false
            const walk = (call: any): boolean => {
              if (!call) return false
              const to = (call.to || "").toLowerCase()
              let val = 0n
              try {
                val = call.value ? BigInt(call.value) : 0n
              } catch {}
              // Ignore reverted internal calls.
              const ok = !call.error && isAcceptedRecipient(to) && val >= MIN_FEE_WEI
              if (ok) return true
              return Array.isArray(call.calls) ? call.calls.some(walk) : false
            }
            return walk(root)
          } catch (e) {
            console.error("[v0] Trace check failed:", e)
            return false
          }
        }

        // FALLBACK 0 (Alchemy enhanced API): alchemy_getAssetTransfers indexes both
        // external and internal ETH transfers. We query transfers TO our recipient
        // and match the one from this exact tx hash. This is Alchemy's canonical way
        // to detect AA/internal value transfers and is very reliable on Base.
        async function checkAlchemyTransfers(): Promise<boolean> {
          if (!ALCHEMY_URL) return false
          for (const recipient of ACCEPTED_RECIPIENTS) {
            try {
              const res = await fetch(ALCHEMY_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  jsonrpc: "2.0",
                  id: 1,
                  method: "alchemy_getAssetTransfers",
                  params: [
                    {
                      toAddress: recipient,
                      category: ["external", "internal"],
                      withMetadata: false,
                      excludeZeroValue: true,
                      maxCount: "0x32",
                      order: "desc",
                    },
                  ],
                }),
              })
              if (!res.ok) continue
              const data = await res.json()
              const transfers: any[] = data?.result?.transfers || []
              const match = transfers.some((t) => {
                const hash = (t.hash || "").toLowerCase()
                // `value` is a decimal ETH number here; compare against the fee in ETH.
                const ethValue = typeof t.value === "number" ? t.value : Number.parseFloat(t.value || "0")
                return hash === txHashStr.toLowerCase() && ethValue >= 0.000004
              })
              if (match) {
                return true
              }
            } catch (e) {
              console.error("[v0] Alchemy getAssetTransfers failed:", e)
            }
          }
          return false
        }

        // FALLBACK 1: Etherscan V2 internal transactions by tx hash (Base chainid
        // 8453). This is the most reliable indexed source for the internal ETH
        // transfer a smart wallet makes. Uses BASESCAN_API_KEY.
        async function checkEtherscanInternal(): Promise<boolean> {
          const key = process.env.BASESCAN_API_KEY
          if (!key || !PAYMENT_RECIPIENT) return false
          try {
            const url = `https://api.etherscan.io/v2/api?chainid=8453&module=account&action=txlistinternal&txhash=${txHashStr}&apikey=${key}`
            const res = await fetch(url)
            if (!res.ok) return false
            const data = await res.json()
            if (data.status !== "1" || !Array.isArray(data.result)) {
              if (data.message && data.message !== "No transactions found") {
              }
              return false
            }
            return data.result.some((itx: any) => {
              const to = (itx.to || "").toLowerCase()
              let val = 0n
              try {
                val = itx.value ? BigInt(itx.value) : 0n
              } catch {}
              const notError = itx.isError === "0" || itx.isError === undefined
              return isAcceptedRecipient(to) && val >= MIN_FEE_WEI && notError
            })
          } catch (e) {
            console.error("[v0] Etherscan internal tx lookup failed:", e)
            return false
          }
        }

        // FALLBACK 2: Blockscout internal-transactions (free; some indexing lag).
        async function checkBlockscout(): Promise<boolean> {
          try {
            const itxRes = await fetch(
              `https://base.blockscout.com/api/v2/transactions/${txHashStr}/internal-transactions`,
              { headers: { Accept: "application/json" } },
            )
            if (!itxRes.ok) return false
            const itxData = await itxRes.json()
            const items: any[] = itxData.items || []
            return items.some((itx) => {
              const to = (itx.to?.hash || itx.to?.address_hash || "").toLowerCase()
              const val = itx.value ? BigInt(itx.value) : 0n
              const succeeded = itx.success !== false && !itx.error
              return isAcceptedRecipient(to) && val >= MIN_FEE_WEI && succeeded
            })
          } catch (e) {
            console.error("[v0] Blockscout internal tx lookup failed:", e)
            return false
          }
        }

        // FALLBACK 3: Blockscout coin-balance / address transactions filtered by
        // this tx hash — catches the value transfer even when the dedicated
        // internal-transactions endpoint is still indexing.
        async function checkBlockscoutAddress(): Promise<boolean> {
          if (!PAYMENT_RECIPIENT) return false
          try {
            const res = await fetch(
              `https://base.blockscout.com/api/v2/addresses/${PAYMENT_RECIPIENT}/internal-transactions?filter=to`,
              { headers: { Accept: "application/json" } },
            )
            if (!res.ok) return false
            const data = await res.json()
            const items: any[] = data.items || []
            return items.some((itx) => {
              const hash = (itx.transaction_hash || itx.tx_hash || "").toLowerCase()
              const to = (itx.to?.hash || itx.to?.address_hash || "").toLowerCase()
              const val = itx.value ? BigInt(itx.value) : 0n
              return hash === txHashStr.toLowerCase() && isAcceptedRecipient(to) && val >= MIN_FEE_WEI
            })
          } catch (e) {
            console.error("[v0] Blockscout address lookup failed:", e)
            return false
          }
        }

        if (!isDirectPayment) {
          // FIRST: decode the calldata (instant, no indexer). This alone should
          // verify Base App smart-wallet payments without any network round-trips.
          if (checkCalldata()) {
            hasInternalPayment = true
          }
        }

        if (!isDirectPayment && !hasInternalPayment) {
          // Account-abstraction + indexing genuinely takes time, so use a generous
          // window. But cap it so distribution still has time to run within the
          // function limit -- bail out of indexing once we've used ~40s of budget.
          const FEE_VERIFY_DEADLINE_MS = 40_000
          for (let attempt = 0; attempt < 10 && !hasInternalPayment; attempt++) {
            if (Date.now() - claimStart > FEE_VERIFY_DEADLINE_MS) {
              console.warn("[v0] Fee verification approaching deadline; stopping indexer retries")
              break
            }
            if (await checkTrace()) {
              hasInternalPayment = true
              break
            }
            if (await checkAlchemyTransfers()) {
              hasInternalPayment = true
              break
            }
            if (await checkEtherscanInternal()) {
              hasInternalPayment = true
              break
            }
            if (await checkBlockscout()) {
              hasInternalPayment = true
              break
            }
            if (await checkBlockscoutAddress()) {
              hasInternalPayment = true
              break
            }
            await new Promise((r) => setTimeout(r, 3000))
          }
        }

        // SECURITY: Block if neither direct nor internal payment to our address
        if (!isDirectPayment && !hasInternalPayment) {
          console.error(`[v0] SECURITY BLOCK: Fee tx ${feeTxHash} did not pay any accepted recipient`)
          console.error(`[v0] Accepted recipients: ${JSON.stringify(ACCEPTED_RECIPIENTS)}`)
          console.error(`[v0] Tx details: to=${txTo}, value=${txValue.toString()}, from=${feeTx.from}`)
          console.error(`[v0] Tx input (first 200): ${String(feeTx.input || feeTx.data || "").slice(0, 200)}`)
          // Dump the raw trace so we can see the exact internal-call structure of this
          // wallet's transaction and pinpoint why none of the detectors matched.
          if (ALCHEMY_URL) {
            try {
              const dump = await fetch(ALCHEMY_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  jsonrpc: "2.0",
                  id: 1,
                  method: "debug_traceTransaction",
                  params: [txHashStr, { tracer: "callTracer" }],
                }),
              })
              const dumpJson = await dump.json()
              console.error(`[v0] RAW TRACE: ${JSON.stringify(dumpJson?.result)?.slice(0, 1500)}`)
            } catch (e) {
              console.error("[v0] Trace dump failed:", e)
            }
          }
          return NextResponse.json(
            { error: "Invalid fee transaction. Payment must be sent to the correct address." },
            { status: 400 },
          )
        }

        // SECURITY: the wallet that PAID the fee must be the wallet that RECEIVES the
        // tokens. Otherwise anyone who pays one fee can redirect the payout to any
        // address or burn another user's cooldown. Accept the payer as:
        //   - tx.from              (EOA paying directly)
        //   - tx.to                (smart wallet calling its own execute())
        //   - any 20-byte word in calldata (ERC-4337 EntryPoint.handleOps sender)
        const recipientLc = recipientAddress!.toLowerCase()
        const recipientWord = recipientLc.slice(2)
        const inputLc = String(feeTx.input || feeTx.data || "").toLowerCase()
        const payerMatches =
          String(feeTx.from || "").toLowerCase() === recipientLc ||
          String(txTo || "").toLowerCase() === recipientLc ||
          inputLc.includes(recipientWord)
        if (!payerMatches) {
          console.error(
            `[v0] SECURITY BLOCK: fee tx ${feeTxHash} was not paid by recipient ${recipientLc} (from=${feeTx.from}, to=${txTo})`,
          )
          return NextResponse.json(
            { error: "The fee must be paid from the wallet that will receive the tokens." },
            { status: 400 },
          )
        }

      } else {
        console.error(`[v0] Could not fetch fee transaction details for ${feeTxHash}`)
        return NextResponse.json(
          { error: "Could not verify fee transaction. Please try again." },
          { status: 400 },
        )
      }

    } catch (feeErr: any) {
      console.error("[v0] Fee verification error:", feeErr)
      // SECURITY: Do NOT proceed without verified fee transaction
      return NextResponse.json(
        { error: "Fee verification failed. Please try again." },
        { status: 400 },
      )
    }


    const user = await pointsDatabase.getUser(userFid)

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    if (user.available_points < 1) {
      return NextResponse.json(
        {
          error: "Insufficient points",
          required: 1,
          available: user.available_points,
          message: `You need at least 1 point to claim tokens. You have ${user.available_points} points.`,
        },
        { status: 400 },
      )
    }

    const pointsToUse = user.available_points
    pointsToRestore = pointsToUse

    // Draw the reward ONLY from tokens the distribution wallet can actually pay
    // out. Previously this was a blind 25%-each draw, and when it landed on a
    // token the wallet had run out of, the user had already paid the fee and got
    // nothing back. The preflight endpoint checks the same stock before charging,
    // so reaching "none in stock" here means stock changed in the last few seconds.
    const stock = await getDistributionStock(pointsToUse)
    const selectedToken = selectClaimToken(stock)

    if (!selectedToken) {
      console.error("[v0] No reward token in stock at payout time; points preserved for FID", userFid)
      return NextResponse.json(
        {
          success: false,
          pointsPreserved: true,
          error: "Rewards are being restocked. Your points are safe -- please try again shortly.",
        },
        { status: 503 },
      )
    }

    // Only the SAFE price checked by getDistributionStock (liquidity, deviation,
    // caps). No stale fallback: without one the claim pauses with points kept.
    const currentTokenPrice = stock.find((s) => s.symbol === selectedToken.symbol && s.inStock)?.priceUsd ?? 0

    const targetDollarValue = targetUsdForPoints(selectedToken.symbol, pointsToUse)

    const tokensToDistributeRaw = currentTokenPrice > 0 ? targetDollarValue / currentTokenPrice : NaN
    // CRITICAL: Truncate to 8 decimal places to prevent NUMERIC_FAULT errors in ethers.js
    // This ensures the amount can be safely converted to wei without overflow/underflow
    const tokensToDistribute = Math.floor(tokensToDistributeRaw * 100000000) / 100000000

    // Hard per-claim caps (USD and tokens), re-checked on the exact payout amount.
    const capCheck = checkClaimCaps(selectedToken.symbol, targetDollarValue, tokensToDistribute, claimPriceConfig())
    if (!(currentTokenPrice > 0) || !capCheck.ok) {
      console.error(`[claim-price] Refusing payout for FID ${userFid} (${selectedToken.symbol}): ${capCheck.ok ? "no safe price" : capCheck.reason}`)
      return NextResponse.json(
        {
          success: false,
          pointsPreserved: true,
          error: "Rewards are paused for a moment while prices settle. Your points are safe -- please try again later.",
        },
        { status: 503 },
      )
    }


    // SERVER-SIDE DISTRIBUTION: Send tokens directly from the distribution wallet
    // This prevents anyone from calling the contract directly to drain tokens

    try {
      // Use raw fetch JSON-RPC calls instead of ethers JsonRpcProvider
      // (ethers v6 JsonRpcProvider fails in Vercel serverless with "e.getAll is not a function")
      const { ethers: ethersLib } = await import("ethers")
      // Alchemy FIRST: broadcasting and receipt polling over the flaky public RPCs
      // was a major cause of dropped/unconfirmed distribution txs. Authenticated
      // Alchemy is far more reliable for eth_sendRawTransaction + receipts.
      const RPCS = [
        process.env.ALCHEMY_API_KEY
          ? `https://base-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}`
          : null,
        "https://mainnet.base.org",
        "https://base.llamarpc.com",
        "https://1rpc.io/base",
      ].filter((u): u is string => !!u)

      // Helper: raw JSON-RPC call with fallback RPCs
      async function rpcCall(method: string, params: any[]): Promise<any> {
        for (const rpcUrl of RPCS) {
          try {
            const res = await fetch(rpcUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            })
            const json = await res.json()
            if (json.error) continue
            return json.result
          } catch { continue }
        }
        throw new Error("All RPCs failed")
      }

      const DIST_PRIVATE_KEY = process.env.DISTRIBUTION_WALLET_PRIVATE_KEY
      if (!DIST_PRIVATE_KEY) {
        console.error("[v0] DISTRIBUTION_WALLET_PRIVATE_KEY is not set!")
        return NextResponse.json(
          { success: false, error: "Distribution wallet not configured. Contact the team." },
          { status: 500 },
        )
      }

      // Create wallet (offline - no provider needed)
      const wallet = new ethersLib.Wallet(DIST_PRIVATE_KEY)
      const walletAddress = wallet.address

      // Check ETH balance via raw RPC
      const ethBalanceHex = await rpcCall("eth_getBalance", [walletAddress, "latest"])
      const ethBalance = BigInt(ethBalanceHex)

      if (ethBalance < ethersLib.parseEther("0.00005")) {
        console.error("[v0] Not enough ETH for gas!")
        return NextResponse.json(
          { success: false, error: "Distribution wallet needs ETH for gas. Contact the team." },
          { status: 500 },
        )
      }

      // Encode ERC20 balanceOf call
      const iface = new ethersLib.Interface([
        "function transfer(address to, uint256 amount) returns (bool)",
        "function balanceOf(address account) view returns (uint256)",
      ])
      const balanceOfData = iface.encodeFunctionData("balanceOf", [walletAddress])

      // Check token balance via raw RPC
      const tokenBalanceHex = await rpcCall("eth_call", [
        { to: selectedToken.contractAddress, data: balanceOfData },
        "latest",
      ])
      const tokenBalance = BigInt(tokenBalanceHex)
      const tokenAmountWei = ethersLib.parseUnits(tokensToDistribute.toFixed(8), 18)

      if (tokenBalance < tokenAmountWei) {
        return NextResponse.json(
          { success: false, error: `Not enough ${selectedToken.symbol} in distribution wallet.` },
          { status: 500 },
        )
      }

      // Get nonce and gas prices via raw RPC
      const [nonceHex, gasPriceHex] = await Promise.all([
        // "pending" so a payout still in the mempool is never given the same nonce.
        rpcCall("eth_getTransactionCount", [walletAddress, "pending"]),
        rpcCall("eth_gasPrice", []),
      ])
      const nonce = Number(nonceHex)
      const gasPrice = BigInt(gasPriceHex)

      // Encode transfer call data
      const transferData = iface.encodeFunctionData("transfer", [recipientAddress, tokenAmountWei])

      // Build and sign EIP-1559 transaction with moderate gas headroom.
      // IMPORTANT: the old 1-gwei priority floor was ~100x Base's typical priority
      // fee and made the node reserve gasLimit x maxFeePerGas ~= 0.00018 ETH
      // upfront -- MORE than the wallet held, so eth_sendRawTransaction rejected
      // with "insufficient funds" and every claim failed with
      // "Failed to distribute tokens". Base priority fees are typically
      // 0.001-0.05 gwei; a 0.01 gwei floor still lands promptly.
      const MIN_PRIORITY = 10_000_000n // 0.01 gwei floor (Base typical: ~0.001-0.05)
      const priorityFee = gasPrice / 2n > MIN_PRIORITY ? gasPrice / 2n : MIN_PRIORITY
      const GAS_LIMIT = 120000n
      const maxFeePerGas = gasPrice * 3n + priorityFee // 3x base + priority for safety

      // Verify the wallet can cover the UPFRONT cost (gasLimit x maxFeePerGas),
      // which is what the node checks at broadcast -- not just actual usage.
      const upfrontCost = GAS_LIMIT * maxFeePerGas
      if (ethBalance < upfrontCost) {
        console.error(
          `[v0] Distribution wallet cannot cover upfront gas: has ${ethersLib.formatEther(ethBalance)} ETH, ` +
            `needs ${ethersLib.formatEther(upfrontCost)} ETH reserved (gasLimit x maxFeePerGas)`,
        )
        return NextResponse.json(
          { success: false, error: "Distribution wallet needs an ETH top-up for gas. Contact the team." },
          { status: 500 },
        )
      }

      const tx = ethersLib.Transaction.from({
        type: 2,
        chainId: 8453, // Base mainnet
        nonce,
        to: selectedToken.contractAddress,
        data: appendBuilderAttribution(transferData), // Base Builder Code (ERC-8021)
        value: 0n,
        gasLimit: GAS_LIMIT,
        maxFeePerGas,
        maxPriorityFeePerGas: priorityFee,
      })

      const signedTx = await wallet.signTransaction(tx)
      // The hash is fixed by the signed bytes; it is tracked across every send attempt.
      const expectedTxHash = ethersLib.keccak256(signedTx)

      // ATOMIC DEDUP: claim the fee tx hash in the DB before broadcasting. The primary
      // key on claim_fee_reservations means two concurrent requests with the same
      // hash cannot both reach eth_sendRawTransaction -- the SELECT-then-proceed check
      // earlier is only a fast path. The reservation is released if we fail BEFORE
      // broadcasting; once a tx is out, the hash stays burned so a stuck/unconfirmed
      // distribution can never be paid twice.
      const { error: reserveErr } = await supabase.from("claim_fee_reservations").insert({
        fee_tx_hash: feeTxHash,
        fid: userFid,
        recipient_address: recipientAddress!.toLowerCase(),
        status: "reserved",
      })
      if (reserveErr) {
        if (reserveErr.code === "23505") {
          console.warn(`[v0] DUPLICATE FEE TX (race): ${feeTxHash} already reserved`)
          return NextResponse.json(
            { error: "This fee transaction has already been used for a claim." },
            { status: 409 },
          )
        }
        console.error("[v0] Fee reservation failed:", reserveErr)
        return NextResponse.json(
          { success: false, error: "Could not lock this claim. Please try again." },
          { status: 500 },
        )
      }
      reservedFeeTxHash = feeTxHash

      // ATOMIC PER-FID RESERVATION: deduct the points in one conditional UPDATE
      // (claim_points) BEFORE broadcasting, so two concurrent claims for the same
      // FID (with different fee txs) cannot both be paid from the same balance.
      const { data: reservedPoints, error: pointsErr } = await supabase.rpc("claim_points", {
        p_fid: userFid,
        p_points: pointsToUse,
      })
      if (pointsErr || !reservedPoints || Number(reservedPoints) < pointsToUse) {
        console.warn(`[v0] Points reservation failed for FID ${userFid}:`, pointsErr?.message || "insufficient/concurrent")
        await supabase.from("claim_fee_reservations").delete().eq("fee_tx_hash", feeTxHash)
        reservedFeeTxHash = null
        return NextResponse.json(
          { success: false, pointsPreserved: true, error: "Another claim is already in progress for this account. Please wait and try again." },
          { status: 409 },
        )
      }
      pointsReserved = true


      // Idempotent broadcast (lib/claim-broadcast.ts): the SAME signed tx only, a
      // by-hash status check before any re-send, and no re-signing / new nonce.
      // From here on we assume the tx may land unless the outcome is a definitive
      // rejection, so a thrown error below can never restore points.
      distributionBroadcast = true
      const broadcast = await broadcastSignedTx({
        signedTx,
        txHash: expectedTxHash,
        rpcUrls: RPCS,
        deadline: claimStart + SAFE_BAIL_MS - 15_000,
      })
      if (broadcast.status === "rejected") {
        // Every node definitively refused it and the hash is unknown everywhere:
        // the tx can never land, so release the fee hash and restore the points.
        console.error(`[v0] Distribution tx rejected by all RPCs for FID ${userFid}:`, broadcast.attempts.map((a) => a.detail).join(" | "))
        distributionBroadcast = false
        await supabase.from("claim_fee_reservations").delete().eq("fee_tx_hash", feeTxHash)
        reservedFeeTxHash = null
        await restorePoints()
        return NextResponse.json(
          { success: false, pointsPreserved: true, error: "Failed to distribute tokens. Please try again." },
          { status: 500 },
        )
      }
      const txHash = broadcast.txHash
      void supabase
        .from("claim_fee_reservations")
        // "unknown" outcomes are stored as broadcast too (the status CHECK constraint
        // allows pending/reserved/broadcast/completed); the hash is kept for reconciliation.
        .update({ status: "broadcast", distribution_tx_hash: txHash })
        .eq("fee_tx_hash", feeTxHash)
        .then(() => {})
      if (broadcast.status === "unknown") {
        console.error(`[v0] Distribution broadcast outcome UNKNOWN for FID ${userFid}; points held. tx=${txHash}`)
      }

      // Wait for receipt (poll every 2s, up to ~36s). Base mines ~every 2s, so this
      // covers ~18 blocks -- plenty for a properly-priced tx to land, while leaving
      // headroom under the 60s function limit for the earlier fee-verification phase.
      let receipt = null
      for (let i = 0; i < 18; i++) {
        // Stop polling if we're about to hit the function time limit -- fall through
        // to the graceful "unconfirmed / points preserved" 503 below instead of being
        // hard-killed mid-loop (which would skip points-preservation entirely).
        if (Date.now() - claimStart > SAFE_BAIL_MS) {
          console.warn(`[v0] Approaching time limit; stopping receipt poll for ${txHash}`)
          break
        }
        await new Promise((r) => setTimeout(r, 2000))
        try {
          receipt = await rpcCall("eth_getTransactionReceipt", [txHash])
          if (receipt) break
        } catch {
          // Receipt not ready yet
        }
      }

      // CRITICAL: NEVER assume success without a confirmed receipt. The old code
      // defaulted to `true` when no receipt arrived, which zeroed the user's points
      // and logged a successful claim even when the tokens were never delivered --
      // exactly the "charged but didn't receive" bug. Now:
      //   - receipt status 0x1 -> confirmed success
      //   - receipt status 0x0 -> reverted (failure, points preserved)
      //   - no receipt          -> treat as NOT successful, preserve points so the
      //                            user can retry and is never robbed.
      const txConfirmed = !!receipt
      const txSuccess = receipt ? receipt.status === "0x1" : false

      // If the distribution tx never confirmed, do NOT deduct points and do NOT log
      // a successful claim. Return an explicit retry response so the user keeps their
      // points. Log loudly for reconciliation against the recorded tx hash.
      if (!txConfirmed) {
        console.error(
          `[v0] DISTRIBUTION UNCONFIRMED -- points PRESERVED for FID ${userFid}. tx=${txHash} recipient=${recipientAddress} token=${selectedToken.symbol} amount=${tokensToDistribute.toFixed(8)}`,
        )
        return NextResponse.json(
          {
            success: false,
            pending: true,
            transactionHash: txHash,
            error:
              "Your token transfer was submitted but hasn't confirmed yet. Check your wallet in a minute -- your points are held for this transfer and will be reconciled if it fails.",
          },
          { status: 503 },
        )
      }

      const distributionResult = {
        success: txSuccess,
        transactionHash: txHash,
        tokenSymbol: selectedToken.symbol,
        tokenName: selectedToken.name,
        error: !txSuccess ? "Transaction reverted" : undefined,
      }

      if (distributionResult.success) {
        // Log claim to database FIRST (anti-spam + audit trail)
        const { error: insertErr } = await supabase.from("token_claims").insert({
          fid: userFid,
          token_type: selectedToken.symbol,
          token_symbol: selectedToken.symbol,
          amount: tokensToDistribute, // numeric column: keep fractional amounts (TABOSHI/PATIENCE were stored as 0)
          points_used: pointsToUse,
          recipient_address: recipientAddress!.toLowerCase(),
          transaction_hash: distributionResult.transactionHash,
          fee_tx_hash: feeTxHash,
          distribution_tx_hash: distributionResult.transactionHash,
          is_live: true,
          claimed_at: new Date().toISOString(),
        })

        if (insertErr) {
          console.error("[v0] Failed to log claim to DB:", insertErr)
          // Don't block the response -- tokens already sent
        } else {
        }

        // Unified activity tracking (fire-and-forget).
        void track.claim(userFid, recipientAddress!.toLowerCase(), {
          tokenSymbol: selectedToken.symbol,
          amount: tokensToDistribute, // numeric column: keep fractional amounts (TABOSHI/PATIENCE were stored as 0)
          pointsUsed: pointsToUse,
          txHash: distributionResult.transactionHash,
        })

        // Deduct points after successful distribution
        // Points were already deducted atomically by claim_points before broadcast.
        await pointsDatabase.updateUser(userFid, {
          claimed_tokens: (user.claimed_tokens || 0) + 1,
        })

        return NextResponse.json({
          success: true,
          needsContractExecution: false,
          serverDistribution: true,
          transactionHash: distributionResult.transactionHash,
          claimParams: {
            points: pointsToUse,
            tokenAddress: selectedToken.contractAddress.toLowerCase(),
            tokenAmount: tokensToDistribute.toFixed(8),
            tokenSymbol: distributionResult.tokenSymbol || selectedToken.symbol,
            tokenName: distributionResult.tokenName || selectedToken.name,
            tokenEmoji: selectedToken.emoji,
            estimatedValueUSD: targetDollarValue,
            currentMarketPrice: currentTokenPrice,
            recipientAddress,
            userFid,
          },
        })
      } else {
        console.error("[v0] Server distribution failed:", distributionResult.error)
        // Reverted on-chain: no tokens moved, so the fee hash can be reused for a retry.
        await supabase.from("claim_fee_reservations").delete().eq("fee_tx_hash", feeTxHash)
        await restorePoints()
        return NextResponse.json(
          {
            success: false,
            pointsPreserved: true,
            error: `Token distribution failed: ${distributionResult.error}`,
          },
          { status: 500 },
        )
      }
    } catch (distError) {
      console.error("[v0] Server distribution error:", distError)
      if (reservedFeeTxHash && !distributionBroadcast) {
        await supabase.from("claim_fee_reservations").delete().eq("fee_tx_hash", reservedFeeTxHash)
      }
      if (!distributionBroadcast) await restorePoints()
      return NextResponse.json(
        {
          success: false,
          error: "Failed to distribute tokens. Please try again.",
          details: distError instanceof Error ? distError.message : "Unknown error",
        },
        { status: 500 },
      )
    }
  } catch (error) {
    console.error("[v0] Claim error:", error)
    return NextResponse.json(
      {
        error: "Failed to process claim",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const fid = searchParams.get("fid")

    if (!fid) {
      return NextResponse.json({ error: "FID required" }, { status: 400 })
    }

    const userFid = Number.parseInt(fid)
    const user = await pointsDatabase.getUser(userFid)

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    const canClaim = user.available_points >= 1

    const potentialDollarValueBushido = (user.available_points / 500) * 0.17
    const potentialDollarValueOthers = (user.available_points / 500) * 0.03

    const [tobyPrice, taboshiPrice, patiencePrice, bushidoPrice] = await Promise.all([
      getCurrentTokenPrice("TOBY"),
      getCurrentTokenPrice("TABOSHI"),
      getCurrentTokenPrice("PATIENCE"),
      getCurrentTokenPrice("BUSHID0TOADZ7"),
    ])

    // Truncate estimated amounts to 8 decimals to prevent frontend parsing errors
    const tokenOptions = [
      {
        symbol: "TOBY",
        name: "TOBY",
        emoji: "🔵",
        weight: 25,
        currentPrice: tobyPrice,
        estimatedAmount: Math.floor((potentialDollarValueOthers / tobyPrice) * 100000000) / 100000000,
        estimatedValue: potentialDollarValueOthers,
      },
      {
        symbol: "TABOSHI",
        name: "TABOSHI",
        emoji: "🍃",
        weight: 25,
        currentPrice: taboshiPrice,
        estimatedAmount: Math.floor((potentialDollarValueOthers / taboshiPrice) * 100000000) / 100000000,
        estimatedValue: potentialDollarValueOthers,
      },
      {
        symbol: "PATIENCE",
        name: "PATIENCE",
        emoji: "🔺",
        weight: 25,
        currentPrice: patiencePrice,
        estimatedAmount: Math.floor((potentialDollarValueOthers / patiencePrice) * 100000000) / 100000000,
        estimatedValue: potentialDollarValueOthers,
      },
      {
        symbol: "BUSHID0TOADZ7",
        name: "BUSHID0TOADZ7",
        emoji: "🌀",
        weight: 25,
        currentPrice: bushidoPrice,
        estimatedAmount: Math.floor((potentialDollarValueBushido / bushidoPrice) * 100000000) / 100000000,
        estimatedValue: potentialDollarValueBushido,
      },
    ]

    return NextResponse.json({
      canClaim,
      userPoints: {
        totalPoints: user.total_points,
        availablePoints: user.available_points,
        claimedTokens: user.claimed_tokens,
      },
      claimRequirements: {
        pointsRequired: 1,
        estimatedValueUSD: (potentialDollarValueBushido + potentialDollarValueOthers * 3) / 4, // Average
        hasEnoughPoints: user.available_points >= 1,
      },
      claimsHistory: [], // TODO: Implement claims history in database
      tokenOptions,
    })
  } catch (error) {
    console.error("❌ Claim GET error:", error)
    return NextResponse.json(
      {
        error: "Failed to get claim status",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    )
  }
}
