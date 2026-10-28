import { encodeFunctionData, type Address, type Hex } from "viem"

// ERC20 ABI for transfer function
const ERC20_TRANSFER_ABI = [
  {
    name: "transfer",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
] as const

export interface BatchCall {
  to: Address
  value: bigint
  data: Hex
}

export interface TokenTransfer {
  tokenAddress: Address
  recipientAddress: Address
  amount: bigint
}

/**
 * Creates a batch call for sending ETH
 */
export function createETHTransferCall(recipientAddress: Address, amountWei: bigint): BatchCall {
  return {
    to: recipientAddress,
    value: amountWei,
    data: "0x" as Hex,
  }
}

/**
 * Creates a batch call for transferring ERC20 tokens
 */
export function createTokenTransferCall(transfer: TokenTransfer): BatchCall {
  const data = encodeFunctionData({
    abi: ERC20_TRANSFER_ABI,
    functionName: "transfer",
    args: [transfer.recipientAddress, transfer.amount],
  })

  return {
    to: transfer.tokenAddress,
    value: BigInt(0),
    data,
  }
}

/**
 * Creates a batch transaction for atomic claim (fee + token distribution)
 * User pays $0.01 ETH fee and receives random token in one transaction
 */
export function createAtomicClaimBatch(
  distributionWalletAddress: Address,
  feeAmountWei: bigint,
  tokenTransfer: TokenTransfer,
): BatchCall[] {
  return [
    // First: User pays $0.01 ETH fee to distribution wallet
    createETHTransferCall(distributionWalletAddress, feeAmountWei),
    // Second: User receives their random token (from distribution wallet)
    createTokenTransferCall(tokenTransfer),
  ]
}

/**
 * Creates a batch transaction for multiple token distributions
 * Useful for admin batch rewards or airdrops
 */
export function createBatchDistributionCalls(transfers: TokenTransfer[]): BatchCall[] {
  return transfers.map((transfer) => createTokenTransferCall(transfer))
}

/**
 * Helper to calculate the total ETH value needed for a batch
 */
export function calculateBatchValue(calls: BatchCall[]): bigint {
  return calls.reduce((total, call) => total + call.value, BigInt(0))
}

/**
 * Formats batch calls for execution via wallet_sendCalls
 */
export interface SendCallsParams {
  version: string
  chainId: string
  from: Address
  // EIP-5792 wire format: value is a 0x-prefixed hex string
  calls: Array<{ to: Address; value: Hex; data: Hex }>
}

export function prepareSendCallsRequest(from: Address, chainId: number, calls: BatchCall[]): SendCallsParams {
  return {
    version: "1.0",
    chainId: `0x${chainId.toString(16)}`,
    from,
    calls: calls.map((call) => ({
      to: call.to,
      value: `0x${call.value.toString(16)}`,
      data: call.data,
    })),
  }
}
