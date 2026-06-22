import { useState } from "react"
import { type Address, type Hex, parseEther } from "viem"
import {
  createAtomicClaimBatch,
  createBatchDistributionCalls,
  prepareSendCallsRequest,
  type TokenTransfer,
  type SendCallsParams,
} from "@/lib/batch-transactions"

const BASE_CHAIN_ID = 8453

export function useBatchTransactions() {
  const [isProcessing, setIsProcessing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /**
   * Execute an atomic claim transaction (fee payment + token receipt in one batch)
   */
  const executeAtomicClaim = async (
    userAddress: Address,
    distributionWalletAddress: Address,
    feeAmountETH: string,
    tokenTransfer: TokenTransfer,
  ): Promise<string | null> => {
    setIsProcessing(true)
    setError(null)

    try {
      console.log("[v0] Preparing atomic claim batch transaction")

      const feeAmountWei = parseEther(feeAmountETH)

      // Create batch calls
      const calls = createAtomicClaimBatch(distributionWalletAddress, feeAmountWei, tokenTransfer)

      console.log("[v0] Batch calls prepared:", calls)

      // Prepare request
      const request = prepareSendCallsRequest(userAddress, BASE_CHAIN_ID, calls)

      console.log("[v0] Sending batch transaction request:", request)

      // Check if wallet supports batch transactions
      if (!window.ethereum) {
        throw new Error("No Ethereum wallet found")
      }

      // Execute batch via wallet_sendCalls (EIP-5792)
      const batchId = await window.ethereum.request({
        method: "wallet_sendCalls",
        params: [request],
      })

      console.log("[v0] Batch transaction submitted:", batchId)

      setIsProcessing(false)
      return batchId as string
    } catch (err) {
      console.error("[v0] Atomic claim batch error:", err)
      const errorMessage = err instanceof Error ? err.message : "Unknown error occurred"
      setError(errorMessage)
      setIsProcessing(false)
      return null
    }
  }

  /**
   * Execute batch token distributions (admin feature)
   */
  const executeBatchDistribution = async (
    fromAddress: Address,
    transfers: TokenTransfer[],
  ): Promise<string | null> => {
    setIsProcessing(true)
    setError(null)

    try {
      console.log("[v0] Preparing batch distribution transaction")

      // Create batch calls
      const calls = createBatchDistributionCalls(transfers)

      console.log("[v0] Batch distribution calls prepared:", calls.length, "transfers")

      // Prepare request
      const request = prepareSendCallsRequest(fromAddress, BASE_CHAIN_ID, calls)

      console.log("[v0] Sending batch distribution request")

      // Check if wallet supports batch transactions
      if (!window.ethereum) {
        throw new Error("No Ethereum wallet found")
      }

      // Execute batch via wallet_sendCalls (EIP-5792)
      const batchId = await window.ethereum.request({
        method: "wallet_sendCalls",
        params: [request],
      })

      console.log("[v0] Batch distribution submitted:", batchId)

      setIsProcessing(false)
      return batchId as string
    } catch (err) {
      console.error("[v0] Batch distribution error:", err)
      const errorMessage = err instanceof Error ? err.message : "Unknown error occurred"
      setError(errorMessage)
      setIsProcessing(false)
      return null
    }
  }

  /**
   * Get the status of a batch transaction
   */
  const getBatchStatus = async (batchId: string): Promise<any> => {
    try {
      if (!window.ethereum) {
        throw new Error("No Ethereum wallet found")
      }

      const status = await window.ethereum.request({
        method: "wallet_getCallsStatus",
        params: [batchId],
      })

      return status
    } catch (err) {
      console.error("[v0] Get batch status error:", err)
      return null
    }
  }

  return {
    executeAtomicClaim,
    executeBatchDistribution,
    getBatchStatus,
    isProcessing,
    error,
  }
}
