import { createPublicClient, http, PublicClient, Transaction, Block, getAddress, encodeFunctionData, toHex } from 'viem'
import { base } from 'viem/chains'

// Flashblocks preconf endpoint (200ms block time)
const PRECONF_RPC = 'https://mainnet-preconf.base.org'

/**
 * Creates a client connected to Base's Flashblocks preconf endpoint
 * This provides access to pending block state, eth_simulateV1, and base_transactionStatus
 */
export function createFlashblocksClient(): PublicClient {
  return createPublicClient({
    chain: base,
    transport: http(PRECONF_RPC),
  }) as unknown as PublicClient
}

/**
 * Simulates a swap against pending (preconfirmed) block state
 * Catches reverts before signing the transaction
 */
export async function simulateSwapTransaction(
  client: PublicClient,
  txData: {
    to: string
    data: string
    value?: string
    from: string
  }
): Promise<{ success: boolean; gasUsed?: string; error?: string }> {
  try {
    // Convert to the format expected by eth_simulateV1
    const calls = [
      {
        to: txData.to,
        data: txData.data,
        value: txData.value || '0x0',
        from: txData.from,
      },
    ]

    // Call eth_simulateV1 with pending block state
    const result = await client.request({
      method: 'eth_simulateV1' as any,
      params: [
        {
          blockStateCalls: [
            {
              blockState: 'pending',
              calls: calls,
            },
          ],
        },
        'pending',
      ] as any,
    })

    const simulationResult = (result as any)?.results?.[0]
    
    if (simulationResult?.status === '0x0') {
      return {
        success: false,
        error: 'Simulation reverted',
      }
    }

    return {
      success: true,
      gasUsed: simulationResult?.gasUsed || '0x0',
    }
  } catch (error) {
    console.error('[v0] Simulation error:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Simulation failed',
    }
  }
}

/**
 * Polls base_transactionStatus for preconfirmed inclusion
 * Much faster than eth_getTransactionReceipt (200ms vs 2s)
 */
export async function pollTransactionStatus(
  client: PublicClient,
  txHash: string,
  maxPolls: number = 10
): Promise<{
  status: 'preconfirmed' | 'confirmed' | 'failed'
  blockNumber?: string
  includedAt?: number
}> {
  let lastError = ''

  for (let i = 0; i < maxPolls; i++) {
    try {
      const status = await client.request({
        method: 'base_transactionStatus' as any,
        params: [txHash],
      } as any)

      const txStatus = status as any

      if (txStatus?.status === 'preconfirmed' || txStatus?.status === 'confirmed') {
        return {
          status: txStatus.status,
          blockNumber: txStatus.block,
          includedAt: Date.now(),
        }
      }

      // Wait 200ms before next poll (Flashblock interval)
      if (i < maxPolls - 1) {
        await new Promise(resolve => setTimeout(resolve, 200))
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'Unknown error'
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  }

  return {
    status: 'failed',
  }
}

/**
 * Get pending block state from Flashblocks
 * Use this to detect price impact before block seals
 */
export async function getPendingBlockState(client: PublicClient) {
  try {
    const pendingBlock = await client.getBlock({
      blockTag: 'pending',
    })

    return {
      blockNumber: pendingBlock.number,
      baseFeePerGas: pendingBlock.baseFeePerGas,
      gasUsed: pendingBlock.gasUsed,
      gasLimit: pendingBlock.gasLimit,
      timestamp: pendingBlock.timestamp,
    }
  } catch (error) {
    console.error('[v0] Error fetching pending block:', error)
    return null
  }
}

/**
 * Calculates optimal gas price using L2 fee heuristics
 * Uses eth_feeHistory to get 50th and 90th percentile rewards
 */
export async function calculateOptimalGasPrice(client: PublicClient) {
  try {
    const feeHistory = await client.request({
      method: 'eth_feeHistory' as any,
      params: [
        '0xa', // Last 10 blocks
        'pending',
        [50, 90], // 50th and 90th percentiles
      ],
    } as any)

    const history = feeHistory as any

    // Get the most recent base fee
    const latestBaseFee = BigInt(history.baseFeePerGas[history.baseFeePerGas.length - 1])
    const nextBaseFee = latestBaseFee * BigInt(110) / BigInt(100) // Estimate 10% increase

    // Get priority fees from rewards
    const rewards = history.reward[history.reward.length - 1] || []
    const standardPriority = BigInt(rewards[0] || '1000000000') // 50th percentile
    const fastPriority = BigInt(rewards[1] || '2000000000') // 90th percentile

    return {
      standard: {
        maxFeePerGas: nextBaseFee * BigInt(2) + standardPriority,
        maxPriorityFeePerGas: standardPriority,
      },
      fast: {
        maxFeePerGas: nextBaseFee * BigInt(2) + fastPriority,
        maxPriorityFeePerGas: fastPriority,
      },
      nextBaseFee,
      latestBaseFee,
    }
  } catch (error) {
    console.error('[v0] Error calculating gas price:', error)
    return null
  }
}

/**
 * Checks L1 fee ratio to determine if deferring is optimal
 * If L1 fee > 80% of total cost, defer until Ethereum congestion subsides
 */
export async function shouldDeferDueToL1Fees(
  client: PublicClient,
  gasLimit: bigint,
  maxFeePerGas: bigint
): Promise<{ shouldDefer: boolean; l1FeeRatio: number }> {
  try {
    // Get L1 fee estimate from GasPriceOracle
    const l1FeeResult = await client.request({
      method: 'eth_call' as any,
      params: [
        {
          to: '0x420000000000000000000000000000000000000F', // GasPriceOracle on Base
          data: '0x519b4bd3', // l1BaseFee() selector
        },
        'latest',
      ],
    } as any)

    const l1BaseFee = BigInt(l1FeeResult as string)
    const l1Fee = l1BaseFee * BigInt(4) // Rough L1 fee calculation

    const l2Cost = gasLimit * maxFeePerGas
    const totalCost = l2Cost + l1Fee
    const ratio = Number(l1Fee * BigInt(100)) / Number(totalCost)

    return {
      shouldDefer: ratio > 0.8,
      l1FeeRatio: ratio,
    }
  } catch (error) {
    console.error('[v0] Error checking L1 fees:', error)
    return {
      shouldDefer: false,
      l1FeeRatio: 0,
    }
  }
}
