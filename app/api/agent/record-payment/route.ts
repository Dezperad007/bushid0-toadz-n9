import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { TOAD_AGENT_SUBSCRIPTION_CONFIG_FALLBACK } from '@/lib/toad-agent-config'

const supabaseUrl = process.env.SUPABASE_URL!
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!
const supabase = createClient(supabaseUrl, supabaseKey)

// Base mainnet USDC + the canonical ERC-20 Transfer event topic.
const USDC_ADDRESS = TOAD_AGENT_SUBSCRIPTION_CONFIG_FALLBACK.USDC_ADDRESS.toLowerCase()
const TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'

// Raw JSON-RPC with fallback RPCs (ethers v6 JsonRpcProvider breaks in Vercel serverless).
const RPCS = ['https://mainnet.base.org', 'https://base.llamarpc.com', 'https://1rpc.io/base']

async function rpcCall(method: string, params: any[]): Promise<any> {
  for (const rpcUrl of RPCS) {
    try {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      })
      const json = await res.json()
      if (json.error) continue
      return json.result
    } catch {
      continue
    }
  }
  throw new Error('All RPCs failed')
}

// Decode a 32-byte indexed topic into a lowercased 0x address (last 20 bytes).
function topicToAddress(topic: string): string {
  return ('0x' + topic.slice(-40)).toLowerCase()
}

export async function POST(request: NextRequest) {
  try {
    const { walletAddress, txHash, amount } = await request.json()

    if (!walletAddress || !txHash || !amount) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    const normalizedWallet = String(walletAddress).toLowerCase()
    const normalizedTx = String(txHash).toLowerCase()

    // Validate the claimed amount matches the canonical subscription price.
    // MUST stay in sync with /api/agent/config and the paywall (priceInBaseUnits = 2_000_000).
    const expectedAmount = TOAD_AGENT_SUBSCRIPTION_CONFIG_FALLBACK.PRICE_IN_BASE_UNITS
    const expectedUsdc = TOAD_AGENT_SUBSCRIPTION_CONFIG_FALLBACK.PRICE_IN_USDC
    if (Number(amount) !== expectedAmount) {
      return NextResponse.json(
        { error: `Invalid amount. Expected ${expectedAmount} base units (${expectedUsdc} USDC)` },
        { status: 400 }
      )
    }

    const recipientAddress = process.env.PAYMENT_RECIPIENT_ADDRESS
    if (!recipientAddress) {
      console.error('[v0] PAYMENT_RECIPIENT_ADDRESS not configured — cannot verify payment')
      return NextResponse.json({ error: 'Payment configuration not set up' }, { status: 500 })
    }
    const normalizedRecipient = recipientAddress.toLowerCase()

    // -------- Replay protection: a tx hash can only ever buy ONE subscription --------
    const { data: existingTx } = await supabase
      .from('agent_subscriptions')
      .select('id')
      .eq('tx_hash', normalizedTx)
      .maybeSingle()

    if (existingTx) {
      console.warn('[v0] Rejected replayed subscription tx:', normalizedTx)
      return NextResponse.json(
        { error: 'This transaction has already been used to activate a subscription.' },
        { status: 409 }
      )
    }

    // -------- On-chain verification: prove the USDC actually moved --------
    // Poll for the receipt (the client may call us right after broadcasting).
    let receipt: any = null
    for (let i = 0; i < 10; i++) {
      try {
        receipt = await rpcCall('eth_getTransactionReceipt', [normalizedTx])
        if (receipt) break
      } catch {
        // not ready yet
      }
      await new Promise((r) => setTimeout(r, 2000))
    }

    if (!receipt) {
      return NextResponse.json(
        { error: 'Transaction not found or not yet confirmed. Please try again in a moment.' },
        { status: 400 }
      )
    }

    if (receipt.status !== '0x1') {
      return NextResponse.json(
        { error: 'On-chain transaction failed (reverted). Subscription not activated.' },
        { status: 400 }
      )
    }

    // Find a USDC Transfer log: correct token, paid by this wallet, sent to our recipient,
    // for at least the expected amount.
    const logs: any[] = Array.isArray(receipt.logs) ? receipt.logs : []
    const validTransfer = logs.find((log) => {
      if (!log || typeof log.address !== 'string') return false
      if (log.address.toLowerCase() !== USDC_ADDRESS) return false
      if (!Array.isArray(log.topics) || log.topics.length < 3) return false
      if (log.topics[0].toLowerCase() !== TRANSFER_TOPIC) return false

      const from = topicToAddress(log.topics[1])
      const to = topicToAddress(log.topics[2])
      if (from !== normalizedWallet) return false
      if (to !== normalizedRecipient) return false

      let value: bigint
      try {
        value = BigInt(log.data)
      } catch {
        return false
      }
      return value >= BigInt(expectedAmount)
    })

    if (!validTransfer) {
      console.warn('[v0] No valid USDC transfer found in tx', normalizedTx, {
        wallet: normalizedWallet,
        recipient: normalizedRecipient,
      })
      return NextResponse.json(
        {
          error:
            'Could not verify a matching USDC payment to the subscription address in this transaction.',
        },
        { status: 400 }
      )
    }

    // Verified amount actually transferred (may exceed the minimum).
    const paidValue = BigInt(validTransfer.data)
    const feeAmount = Math.floor(Number(paidValue) * (TOAD_AGENT_SUBSCRIPTION_CONFIG_FALLBACK.FEE_PERCENTAGE / 100))

    console.log('[v0] Verified on-chain USDC subscription payment:', {
      wallet: normalizedWallet,
      txHash: normalizedTx,
      paidBaseUnits: paidValue.toString(),
      block: Number(receipt.blockNumber),
    })

    // -------- Record the verified subscription --------
    const expiresAt = new Date(
      Date.now() + TOAD_AGENT_SUBSCRIPTION_CONFIG_FALLBACK.DURATION_DAYS * 24 * 60 * 60 * 1000
    )

    const { data, error } = await supabase
      .from('agent_subscriptions')
      .insert({
        wallet_address: normalizedWallet,
        tx_hash: normalizedTx,
        amount_usdc: Number(paidValue) / 1000000,
        fee_amount_usdc: feeAmount / 1000000,
        expires_at: expiresAt.toISOString(),
        status: 'active',
        chain_id: TOAD_AGENT_SUBSCRIPTION_CONFIG_FALLBACK.CHAIN_ID,
        verified: true,
        verified_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (error) {
      // Unique-constraint race: another request recorded this tx first.
      if ((error as any).code === '23505') {
        return NextResponse.json(
          { error: 'This transaction has already been used to activate a subscription.' },
          { status: 409 }
        )
      }
      console.error('[v0] Database error recording subscription:', error)
      return NextResponse.json({ error: 'Failed to record subscription' }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      subscription: data,
      expiresAt: expiresAt.toISOString(),
      message: 'Subscription activated! Enjoy unlimited toad agent access for 30 days.',
    })
  } catch (error) {
    console.error('[v0] Payment recording error:', error)
    return NextResponse.json({ error: 'Failed to process payment' }, { status: 500 })
  }
}
