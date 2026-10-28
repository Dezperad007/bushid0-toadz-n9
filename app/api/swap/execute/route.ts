import { type NextRequest, NextResponse } from "next/server"
import { encodeFunctionData, parseUnits } from "viem"
import { createFlashblocksClient, simulateSwapTransaction, calculateOptimalGasPrice, shouldDeferDueToL1Fees } from "@/lib/flashblocks"

// ERC20 ABI for approval
const ERC20_ABI = [
  {
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    name: "approve",
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
    type: "function",
  },
] as const

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { walletAddress, fromToken, toToken, fromAmount, fromDecimals, quote, provider } = body

    if (!walletAddress) {
      return NextResponse.json({ error: "Wallet address required" }, { status: 400 })
    }

    // Initialize Flashblocks client for simulation and 0x fallback
    const fbClient = createFlashblocksClient()

    // If we have a pre-fetched quote with tx data, use it directly
    if (quote?.to && quote?.data) {
      // Simulate the swap against pending block state
      console.log('[v0] Simulating swap against pending block...')
      const simulation = await simulateSwapTransaction(fbClient, {
        to: quote.to,
        data: quote.data,
        value: quote.value || "0x0",
        from: walletAddress,
      })

      if (!simulation.success) {
        return NextResponse.json(
          { error: `Simulation failed: ${simulation.error}` },
          { status: 400 }
        )
      }

      console.log('[v0] Simulation passed, calculating optimal gas price...')

      // Get optimal gas prices
      const gasPrices = await calculateOptimalGasPrice(fbClient)
      if (!gasPrices) {
        return NextResponse.json(
          { error: "Failed to calculate gas prices" },
          { status: 500 }
        )
      }

      // Check if L1 fees are too high
      const gasLimit = BigInt(quote.estimatedGas || 200000)
      const { shouldDefer, l1FeeRatio } = await shouldDeferDueToL1Fees(
        fbClient,
        gasLimit,
        gasPrices.standard.maxFeePerGas
      )

      if (shouldDefer) {
        console.log(`[v0] L1 fee ratio ${(l1FeeRatio * 100).toFixed(1)}% > 80%, deferring...`)
        return NextResponse.json(
          {
            error: "Ethereum congestion too high",
            message: `L1 fees are ${(l1FeeRatio * 100).toFixed(1)}% of total cost. Consider retrying later.`,
            deferred: true,
          },
          { status: 429 }
        )
      }

      // Use fast prices for better inclusion
      const selectedPrices = gasPrices.fast

      return NextResponse.json({
        txData: {
          to: quote.to,
          data: quote.data,
          value: quote.value || "0x0",
          gas: `0x${Math.ceil(Number(gasLimit) * 1.1).toString(16)}`, // 10% buffer
          maxFeePerGas: `0x${selectedPrices.maxFeePerGas.toString(16)}`,
          maxPriorityFeePerGas: `0x${selectedPrices.maxPriorityFeePerGas.toString(16)}`,
        },
        // Include approval if needed
        approvalTx: quote.allowanceTarget ? {
          from: walletAddress,
          to: fromToken,
          data: encodeFunctionData({
            abi: ERC20_ABI,
            functionName: "approve",
            args: [quote.allowanceTarget as `0x${string}`, BigInt("0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff")],
          }),
          value: "0x0",
          gas: "0x15F90", // 90k for approval
        } : null,
        simulation: {
          success: true,
          gasUsed: simulation.gasUsed,
        },
        gasStrategy: "fast", // Using Flashblocks optimization
        provider: quote.provider || "0x",
      })
    }

    // Use 0x API for swap execution
    const sellAmount = fromDecimals 
      ? parseUnits(fromAmount, fromDecimals).toString()
      : parseUnits(fromAmount, 18).toString()

    const apiKey = process.env.ZEROX_API_KEY

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    }
    if (apiKey) {
      headers["0x-api-key"] = apiKey
    }

    const params = new URLSearchParams({
      sellToken: fromToken === "0x0000000000000000000000000000000000000000" ? "ETH" : fromToken,
      buyToken: toToken === "0x0000000000000000000000000000000000000000" ? "ETH" : toToken,
      sellAmount,
      takerAddress: walletAddress,
    })

    console.log('[v0] Fetching 0x quote for execute...')
    const response = await fetch(`https://base.api.0x.org/swap/v1/quote?${params}`, {
      headers,
    })

    if (!response.ok) {
      const errorText = await response.text()
      console.error("[v0] 0x API error:", errorText)
      return NextResponse.json({ error: "Failed to get swap quote" }, { status: 500 })
    }

    const data = await response.json()

    // Simulate before returning to user
    const simulation = await simulateSwapTransaction(fbClient, {
      to: data.to,
      data: data.data,
      value: data.value || "0x0",
      from: walletAddress,
    })

    if (!simulation.success) {
      console.log(`[v0] Quote simulation failed: ${simulation.error}`)
      return NextResponse.json(
        { error: `Quote would revert: ${simulation.error}` },
        { status: 400 }
      )
    }

    // Get optimal gas prices
    const gasPrices = await calculateOptimalGasPrice(fbClient)

    // Check if approval is needed
    let approvalTx = null
    if (data.allowanceTarget && fromToken !== "0x0000000000000000000000000000000000000000") {
      approvalTx = {
        from: walletAddress,
        to: fromToken,
        data: encodeFunctionData({
          abi: ERC20_ABI,
          functionName: "approve",
          args: [data.allowanceTarget as `0x${string}`, BigInt("0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff")],
        }),
        value: "0x0",
        gas: "0x15F90", // 90k for approval
      }
    }

    const selectedPrices = gasPrices?.fast || {
      maxFeePerGas: BigInt(data.estimatedGas || 100000),
      maxPriorityFeePerGas: BigInt(1000000000),
    }

    return NextResponse.json({
      txData: {
        to: data.to,
        data: data.data,
        value: data.value || "0x0",
        gas: data.estimatedGas ? `0x${Math.ceil(parseInt(data.estimatedGas) * 1.1).toString(16)}` : "0x30D40",
        maxFeePerGas: `0x${selectedPrices.maxFeePerGas.toString(16)}`,
        maxPriorityFeePerGas: `0x${selectedPrices.maxPriorityFeePerGas.toString(16)}`,
      },
      approvalTx,
      buyAmount: data.buyAmount,
      sellAmount: data.sellAmount,
      gasStrategy: "flashblocks",
      provider: "0x",
    })

  } catch (error) {
    console.error("[v0] Execute error:", error)
    return NextResponse.json(
      { error: "Failed to prepare swap" },
      { status: 500 }
    )
  }
}
