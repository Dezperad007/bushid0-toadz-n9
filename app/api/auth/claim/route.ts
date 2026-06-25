import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { pointsDatabase } from "@/lib/database"
import { ethers } from "ethers"
import { isWalletBlocked } from "@/lib/wallet-blocklist"
import { walletToFid } from "@/lib/wallet-fid"

// Initialize Supabase client
const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

const SCAM_TOKEN_ADDRESS = "0x1e358596f48420fe4cd147dcc850661632125e21" // @TronVanity88_bot

const TOKENS = {
  TOBY: {
    symbol: "TOBY",
    name: "TOBY",
    emoji: "🔵",
    contractAddress: "0xb8D98a102b0079B69FFbc760C8d857A31653e56e",
    weight: 25,
  },
  TABOSHI: {
    symbol: "TABOSHI",
    name: "TABOSHI",
    emoji: "🍃",
    contractAddress: "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f",
    weight: 25,
  },
  PATIENCE: {
    symbol: "PATIENCE",
    name: "PATIENCE",
    emoji: "🔺",
    contractAddress: "0x6D96f18F00B815B2109A3766E79F6A7aD7785624",
    weight: 25,
  },
  BUSHID0TOADZ7: {
    symbol: "BUSHID0TOADZ7",
    name: "bushid0toadz7",
    emoji: "🌀",
    contractAddress: "0x28736234cb2d7b305ce07157f6bc07daca08f3b7",
    weight: 25,
  },
}

function selectRandomToken(): (typeof TOKENS)[keyof typeof TOKENS] {
  // Random selection with weighted probability
  const totalWeight = Object.values(TOKENS).reduce((sum, token) => sum + token.weight, 0)
  let random = Math.random() * totalWeight
  for (const token of Object.values(TOKENS)) {
    random -= token.weight
    if (random <= 0) {
      return token
    }
  }
  return TOKENS.TOBY // Fallback
}

// Token contract addresses for DexScreener lookup
const TOKEN_ADDRESSES: Record<string, string> = {
  TOBY: "0xb8d98a102b0079b69ffbc760c8d857a31653e56e",
  TABOSHI: "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f",
  PATIENCE: "0x6d96f18f00b815b2109a3766e79f6a7ad7785624",
  BUSHID0TOADZ7: "0x28736234cb2d7b305ce07157f6bc07daca08f3b7",
}

const FALLBACK_PRICES: Record<string, number> = {
  TOBY: 0.000008,
  TABOSHI: 0.0013,
  PATIENCE: 0.0005,
  BUSHID0TOADZ7: 0.000015,
}

async function getCurrentTokenPrice(tokenSymbol: string): Promise<number> {
  try {
    const address = TOKEN_ADDRESSES[tokenSymbol]
    if (!address) return FALLBACK_PRICES[tokenSymbol] || 0.000001

    // Fetch directly from DexScreener (no internal API call)
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${address}`, {
      headers: { Accept: "application/json" },
    })
    if (!res.ok) throw new Error("DexScreener fetch failed")
    const data = await res.json()

    const pair = data.pairs?.find((p: any) => p.chainId === "base") || data.pairs?.[0]
    if (pair?.priceUsd) return parseFloat(pair.priceUsd)

    return FALLBACK_PRICES[tokenSymbol] || 0.000001
  } catch (error) {
    console.error("[v0] Price fetch error:", error)
    return FALLBACK_PRICES[tokenSymbol] || 0.000001
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()

    let userFid: number | null = null
    let recipientAddress: string | null = null

    // Method 3: Check for SIWE signature (Base App wallet users)
    if (!userFid && body.walletAddress && body.siweSignature && body.siweMessage) {
      const { verifySIWESignature, storeSignature, isNonceUsed } = await import("@/lib/siwe-utils")
      const siweMessage = body.siweMessage as { address: string; nonce: string; chainId: number }
      const address = siweMessage.address.toLowerCase()

      // Check for replay attacks
      const nonceUsed = await isNonceUsed(siweMessage.nonce)
      if (nonceUsed) {
        return NextResponse.json({ error: "Nonce has already been used" }, { status: 400 })
      }

      // Verify SIWE signature
      const verification = await verifySIWESignature(siweMessage, body.siweSignature)
      if (!verification.valid) {
        return NextResponse.json({ error: "Invalid SIWE signature" }, { status: 400 })
      }

      // Store signature for replay prevention
      await storeSignature(address, siweMessage.nonce, body.siweSignature, siweMessage.chainId)

      // CANONICAL pseudo-FID so the claim reads the SAME user_profiles row that
      // points/games/profile/leaderboard use. (Previously this used a +3000000
      // range that pointed at a different, empty row -> claims always failed.)
      userFid = walletToFid(address)
      recipientAddress = address
    }

    // Method 4: Check for FID in headers (Farcaster authenticated)
    if (!userFid) {
      const headerFid = request.headers.get("X-User-FID")
      if (headerFid) {
        userFid = Number.parseInt(headerFid)
      }
    }

    // Method 5: Check for FID in body (direct API call)
    if (!userFid && body.fid) {
      userFid = Number.parseInt(body.fid)
    }

    // Method 6: Check for wallet address fallback (legacy wallet users)
    if (!userFid && body.walletAddress) {
      // CANONICAL pseudo-FID (keccak256 -> mod 1e6 + 2_000_000) so this matches
      // the row used everywhere else for this wallet.
      userFid = walletToFid(body.walletAddress)
      recipientAddress = body.walletAddress
    }

    // Get recipient address from body (this should be provided by the frontend now)
    if (!recipientAddress) {
      recipientAddress = body.recipientAddress
    }

    // If still no recipient address, try to use the wallet address
    if (!recipientAddress && body.walletAddress) {
      recipientAddress = body.walletAddress
    }



    // Check wallet blocklist FIRST
    if (recipientAddress && isWalletBlocked(recipientAddress)) {
      console.log(`[v0] BLOCKED wallet attempted claim: ${recipientAddress}`)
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
          debug: {
            headerFid,
            bodyFid: body.fid,
            bodyWalletAddress: body.walletAddress,
            bodyRecipientAddress: body.recipientAddress,
          },
        },
        { status: 400 },
      )
    }

    // === ANTI-SPAM: Block brand new accounts (must exist for at least 5 minutes) ===
    const { data: userProfile } = await supabase
      .from("user_profiles")
      .select("created_at")
      .eq("fid", userFid)
      .single()

    if (userProfile) {
      const accountAge = Date.now() - new Date(userProfile.created_at).getTime()
      const MIN_ACCOUNT_AGE_MS = 5 * 60 * 1000 // 5 minutes
      if (accountAge < MIN_ACCOUNT_AGE_MS) {
        const minutesLeft = Math.ceil((MIN_ACCOUNT_AGE_MS - accountAge) / 60000)
        console.log(`[v0] BLOCKED: New account FID ${userFid} is only ${Math.floor(accountAge / 1000)}s old`)
        return NextResponse.json(
          { error: `New accounts must wait ${minutesLeft} minute(s) before claiming.` },
          { status: 429 },
        )
      }
    }

    // === ANTI-SPAM: Daily limit (max 3 claims per 24 hours per FID) ===
    const { data: dailyClaims } = await supabase
      .from("token_claims")
      .select("id")
      .eq("fid", userFid)
      .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())

    if (dailyClaims && dailyClaims.length >= 3) {
      console.log(`[v0] DAILY LIMIT: FID ${userFid} has ${dailyClaims.length} claims in 24h`)
      return NextResponse.json(
        { error: "Daily claim limit reached (3 per day). Try again tomorrow." },
        { status: 429 },
      )
    }

    // === ANTI-SPAM: Short cooldown (15 min between claims per FID) ===
    const COOLDOWN_MS = 15 * 60 * 1000 // 15 minutes
    const { data: recentClaims, error: recentErr } = await supabase
      .from("token_claims")
      .select("id, created_at")
      .eq("fid", userFid)
      .gte("created_at", new Date(Date.now() - COOLDOWN_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(1)

    if (!recentErr && recentClaims && recentClaims.length > 0) {
      const lastClaimTime = new Date(recentClaims[0].created_at).getTime()
      const nextClaimTime = lastClaimTime + COOLDOWN_MS
      const minutesLeft = Math.ceil((nextClaimTime - Date.now()) / 60000)
      console.log(`[v0] COOLDOWN: FID ${userFid} claimed too recently, ${minutesLeft}m left`)
      return NextResponse.json(
        { error: `Cooldown active. You can claim again in ${minutesLeft} minute${minutesLeft !== 1 ? "s" : ""}.` },
        { status: 429 },
      )
    }

    // === ANTI-SPAM: Short cooldown per wallet address (15 min) ===
    const { data: recentWalletClaims } = await supabase
      .from("token_claims")
      .select("id, created_at")
      .eq("recipient_address", recipientAddress.toLowerCase())
      .gte("created_at", new Date(Date.now() - COOLDOWN_MS).toISOString())
      .limit(1)

    if (recentWalletClaims && recentWalletClaims.length > 0) {
      console.log(`[v0] COOLDOWN: Wallet ${recipientAddress} claimed too recently`)
      return NextResponse.json(
        { error: "This wallet claimed recently. Wait 15 minutes between claims." },
        { status: 429 },
      )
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
        console.log(`[v0] DUPLICATE FEE TX: ${feeTxHash} already used`)
        return NextResponse.json(
          { error: "This fee transaction has already been used for a claim." },
          { status: 400 },
        )
      }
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
          console.log(`[v0] ⚠️ Wallet ${recipientAddress} flagged for holding scam token`)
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
      // Prefer the reliable Alchemy RPC (we have an API key) first — the public RPCs
      // below are frequently rate-limited from serverless, which caused intermittent
      // "Fee transaction not confirmed" failures (notably in the Farcaster web client).
      const ALCHEMY_RPC_KEY = process.env.ALCHEMY_API_KEY
      const BASE_RPCS = [
        ...(ALCHEMY_RPC_KEY ? [`https://base-mainnet.g.alchemy.com/v2/${ALCHEMY_RPC_KEY}`] : []),
        "https://mainnet.base.org",
        "https://base.llamarpc.com",
        "https://1rpc.io/base",
      ]

      const rpc = async (method: string, params: any[]) => {
        for (const rpcUrl of BASE_RPCS) {
          try {
            const r = await fetch(rpcUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            })
            if (!r.ok) continue // rate-limited / unavailable — try next RPC
            const j = await r.json()
            if (j.error) continue // try next RPC
            return j.result
          } catch { continue }
        }
        throw new Error("All RPCs failed")
      }

      // Retry receipt fetch with backoff (tx may still be pending). Widen the window
      // to ~24s so slower confirmations (e.g. EOA wallets in Farcaster web) are caught.
      // We poll BOTH the receipt and the tx so RPC flakiness on one call doesn't block.
      let feeReceipt: any = null
      let feeTx: any = null
      for (let attempt = 0; attempt < 8; attempt++) {
        try {
          if (!feeReceipt) feeReceipt = await rpc("eth_getTransactionReceipt", [feeTxHash])
        } catch { /* retry */ }
        try {
          if (!feeTx) feeTx = await rpc("eth_getTransactionByHash", [feeTxHash])
        } catch { /* retry */ }
        // Best case: we have a receipt. Stop early.
        if (feeReceipt) break
        await new Promise((r) => setTimeout(r, 3000))
      }

      // A receipt with status 0x0 means the tx genuinely reverted — always reject.
      if (feeReceipt && feeReceipt.status === "0x0") {
        console.error(`[v0] Fee tx ${feeTxHash} reverted (status 0x0)`)
        return NextResponse.json({ error: "Fee transaction failed (reverted)." }, { status: 400 })
      }

      // Whether we positively confirmed success via the receipt. When false (RPCs
      // couldn't return a receipt), we still proceed if the tx is at least MINED,
      // but the downstream check then REQUIRES a revert-safe verification source.
      const receiptConfirmed = !!feeReceipt && feeReceipt.status === "0x1"
      const txMined = !!feeTx && feeTx.blockNumber != null && feeTx.blockNumber !== "0x0"

      if (!receiptConfirmed && !txMined) {
        console.error(
          `[v0] Fee tx not confirmed for ${feeTxHash}: receipt=${!!feeReceipt} txMined=${txMined}`,
        )
        return NextResponse.json(
          { error: "Fee transaction not confirmed or failed." },
          { status: 400 },
        )
      }

      if (!receiptConfirmed) {
        console.log(
          `[v0] Receipt unavailable for ${feeTxHash} but tx is mined — will require a revert-safe payment proof.`,
        )
      }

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

      console.log("[v0] Claim fee verification — accepted recipients:", ACCEPTED_RECIPIENTS)

      if (feeTx) {
        const txTo = feeTx.to?.toLowerCase()
        const txValue = feeTx.value ? BigInt(feeTx.value) : 0n
        console.log(`[v0] Fee tx top-level to=${txTo} value=${txValue.toString()}`)

        // SECURITY CHECK 1: For direct ETH transfers (EOA wallets, e.g. Farcaster),
        // verify recipient is an accepted payment address and value >= min fee.
        const isDirectPayment = isAcceptedRecipient(txTo) && txValue >= MIN_FEE_WEI

        // SECURITY CHECK 2: For smart contract wallets (Coinbase Smart Wallet in the
        // Base App / account abstraction), the fee reaches us via an INTERNAL call
        // from the wallet contract — the top-level tx.to is the wallet/EntryPoint and
        // a plain ETH transfer emits no logs. So we verify against Blockscout's
        // internal-transactions API, which records these internal ETH transfers.
        let hasInternalPayment = false
        // Revert-safe proofs only: on-chain trace + indexers reflect ACTUAL execution
        // (a reverted tx would not show the transfer). Used when we couldn't read the
        // receipt's success status, so we never accept a reverted tx in that case.
        let hasRevertSafeInternal = false
        const txHashStr = String(feeTxHash)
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
              console.log("[v0] Internal payment verified via calldata (direct execute)")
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
                    console.log("[v0] Internal payment verified via calldata (handleOps)")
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
                console.log("[v0] Internal payment verified via alchemy_getAssetTransfers")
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
                console.log(`[v0] Etherscan internal status: ${data.message}`)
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

        // Are we satisfied the fee was paid? When the receipt confirmed success we
        // accept any proof (direct value, calldata, trace, indexer). When the receipt
        // could NOT be read, we require a revert-safe proof (trace/indexer) so a
        // reverted tx can never be accepted on the basis of calldata or raw tx value.
        const satisfied = () =>
          receiptConfirmed ? isDirectPayment || hasInternalPayment : hasRevertSafeInternal

        if (!isDirectPayment && receiptConfirmed) {
          // FIRST: decode the calldata (instant, no indexer). This alone verifies
          // Base App smart-wallet payments without any network round-trips. Only used
          // when the receipt confirmed success (calldata reflects intent, not outcome).
          if (checkCalldata()) {
            hasInternalPayment = true
          }
        }

        if (!satisfied()) {
          // Account-abstraction + indexing genuinely takes time, so use a generous
          // window (~30s). Try the real-time trace first, then indexed sources.
          for (let attempt = 0; attempt < 10 && !satisfied(); attempt++) {
            if (await checkTrace()) {
              hasInternalPayment = true
              hasRevertSafeInternal = true
              console.log("[v0] Internal payment verified via trace")
              break
            }
            if (await checkAlchemyTransfers()) {
              hasInternalPayment = true
              hasRevertSafeInternal = true
              break
            }
            if (await checkEtherscanInternal()) {
              hasInternalPayment = true
              hasRevertSafeInternal = true
              console.log("[v0] Internal payment verified via Etherscan")
              break
            }
            if (await checkBlockscout()) {
              hasInternalPayment = true
              hasRevertSafeInternal = true
              console.log("[v0] Internal payment verified via Blockscout (tx)")
              break
            }
            if (await checkBlockscoutAddress()) {
              hasInternalPayment = true
              hasRevertSafeInternal = true
              console.log("[v0] Internal payment verified via Blockscout (address)")
              break
            }
            console.log(`[v0] Internal payment not yet found, attempt ${attempt + 1}/10`)
            await new Promise((r) => setTimeout(r, 3000))
          }
        }

        // SECURITY: Block unless the payment is satisfactorily proven.
        if (!satisfied()) {
          console.error(`[v0] SECURITY BLOCK: Fee tx ${feeTxHash} did not pay any accepted recipient`)
          console.error(`[v0] receiptConfirmed=${receiptConfirmed} revertSafeProof=${hasRevertSafeInternal}`)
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

        console.log(`[v0] Fee verified: ${feeTxHash} - direct=${isDirectPayment}, internal=${hasInternalPayment}`)
      } else {
        console.error(`[v0] Could not fetch fee transaction details for ${feeTxHash}`)
        return NextResponse.json(
          { error: "Could not verify fee transaction. Please try again." },
          { status: 400 },
        )
      }

      const confirmedBlock = feeReceipt?.blockNumber ?? feeTx?.blockNumber
      console.log(
        `[v0] Fee verified: ${feeTxHash}` +
          (confirmedBlock ? ` confirmed in block ${Number(confirmedBlock)}` : " (receipt pending, proof revert-safe)"),
      )
    } catch (feeErr: any) {
      console.error("[v0] Fee verification error:", feeErr)
      // SECURITY: Do NOT proceed without verified fee transaction
      return NextResponse.json(
        { error: "Fee verification failed. Please try again." },
        { status: 400 },
      )
    }

    console.log(`[v0] Processing claim for FID ${userFid}, recipient: ${recipientAddress}`)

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

    const selectedToken = selectRandomToken()
    const pointsToUse = user.available_points

    const currentTokenPrice = await getCurrentTokenPrice(selectedToken.symbol)

    let targetDollarValue: number
    if (selectedToken.symbol === "BUSHID0TOADZ7") {
      targetDollarValue = (pointsToUse / 500) * 0.17
    } else {
      targetDollarValue = (pointsToUse / 500) * 0.03
    }

    const tokensToDistributeRaw = targetDollarValue / currentTokenPrice
    // CRITICAL: Truncate to 8 decimal places to prevent NUMERIC_FAULT errors in ethers.js
    // This ensures the amount can be safely converted to wei without overflow/underflow
    const tokensToDistribute = Math.floor(tokensToDistributeRaw * 100000000) / 100000000

    console.log(`[v0] Selected token: ${selectedToken.symbol}`)
    console.log(`[v0] Points to use: ${pointsToUse}`)
    console.log(`[v0] Target dollar value: $${targetDollarValue.toFixed(6)}`)
    console.log(`[v0] Current market price: $${currentTokenPrice}`)
    console.log(`[v0] Tokens to distribute: ${tokensToDistribute.toFixed(8)}`)

    // SERVER-SIDE DISTRIBUTION: Send tokens directly from the distribution wallet
    // This prevents anyone from calling the contract directly to drain tokens
    console.log(`[v0] Executing server-side distribution to ${recipientAddress}`)

    try {
      // Use raw fetch JSON-RPC calls instead of ethers JsonRpcProvider
      // (ethers v6 JsonRpcProvider fails in Vercel serverless with "e.getAll is not a function")
      const { ethers: ethersLib } = await import("ethers")
      const RPCS = ["https://mainnet.base.org", "https://base.llamarpc.com", "https://1rpc.io/base"]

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
      console.log(`[v0] Distribution wallet: ${walletAddress}`)

      // Check ETH balance via raw RPC
      const ethBalanceHex = await rpcCall("eth_getBalance", [walletAddress, "latest"])
      const ethBalance = BigInt(ethBalanceHex)
      console.log(`[v0] Distribution wallet ETH: ${ethersLib.formatEther(ethBalance)}`)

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
      console.log(`[v0] Token balance: ${ethersLib.formatUnits(tokenBalance, 18)} ${selectedToken.symbol}`)
      console.log(`[v0] Sending: ${tokensToDistribute.toFixed(8)} ${selectedToken.symbol}`)

      if (tokenBalance < tokenAmountWei) {
        return NextResponse.json(
          { success: false, error: `Not enough ${selectedToken.symbol} in distribution wallet.` },
          { status: 500 },
        )
      }

      // Get nonce and gas prices via raw RPC
      const [nonceHex, gasPriceHex] = await Promise.all([
        rpcCall("eth_getTransactionCount", [walletAddress, "latest"]),
        rpcCall("eth_gasPrice", []),
      ])
      const nonce = Number(nonceHex)
      const gasPrice = BigInt(gasPriceHex)

      // Encode transfer call data
      const transferData = iface.encodeFunctionData("transfer", [recipientAddress, tokenAmountWei])

      // Build and sign EIP-1559 transaction
      const tx = ethersLib.Transaction.from({
        type: 2,
        chainId: 8453, // Base mainnet
        nonce,
        to: selectedToken.contractAddress,
        data: transferData,
        value: 0n,
        gasLimit: 100000n,
        maxFeePerGas: gasPrice * 2n, // 2x current gas price for safety
        maxPriorityFeePerGas: gasPrice > 1000000n ? gasPrice / 2n : 1000000n,
      })

      const signedTx = await wallet.signTransaction(tx)
      console.log(`[v0] Transaction signed, broadcasting...`)

      // Broadcast via raw RPC
      const txHash = await rpcCall("eth_sendRawTransaction", [signedTx])
      console.log(`[v0] Tx sent: ${txHash}`)

      // Wait for receipt (poll every 2s, max 30s)
      let receipt = null
      for (let i = 0; i < 15; i++) {
        await new Promise((r) => setTimeout(r, 2000))
        try {
          receipt = await rpcCall("eth_getTransactionReceipt", [txHash])
          if (receipt) break
        } catch {
          // Receipt not ready yet
        }
      }

      const txSuccess = receipt ? receipt.status === "0x1" : true // assume success if no receipt yet
      console.log(`[v0] Tx result: ${txSuccess ? "confirmed" : "failed"}${receipt ? ` in block ${Number(receipt.blockNumber)}` : " (pending)"}`)

      const distributionResult = {
        success: txSuccess,
        transactionHash: txHash,
        tokenSymbol: selectedToken.symbol,
        tokenName: selectedToken.name,
        error: !txSuccess ? "Transaction reverted" : undefined,
      }
      console.log("[v0] Distribution result:", distributionResult)

      if (distributionResult.success) {
        // Log claim to database FIRST (anti-spam + audit trail)
        const { error: insertErr } = await supabase.from("token_claims").insert({
          fid: userFid,
          token_type: selectedToken.element || selectedToken.symbol,
          token_symbol: selectedToken.symbol,
          amount: Math.round(tokensToDistribute),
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
          console.log(`[v0] Claim logged to DB for FID ${userFid}`)
        }

        // Deduct points after successful distribution
        await pointsDatabase.updateUser(userFid, {
          available_points: 0,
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
            userFid,
          },
        })
      } else {
        console.error("[v0] Server distribution failed:", distributionResult.error)
        return NextResponse.json(
          {
            success: false,
            error: `Token distribution failed: ${distributionResult.error}`,
          },
          { status: 500 },
        )
      }
    } catch (distError) {
      console.error("[v0] Server distribution error:", distError)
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
        name: "bushid0toadz7",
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
