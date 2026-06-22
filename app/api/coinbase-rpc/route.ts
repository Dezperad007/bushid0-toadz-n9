import { type NextRequest, NextResponse } from "next/server"

// Coinbase Developer Platform configuration
const COINBASE_API_URL = "https://api.developer.coinbase.com/rpc/v1/base/2V21mddyWLoBEmZ3QSTnQGh2iH6oJTHk"
const COINBASE_API_KEY = process.env.COINBASE_API_KEY || "c55a6adc-0d13-44cd-94df-daa9243b85c2"

interface CoinbaseRPCRequest {
  jsonrpc: string
  id: number
  method: string
  params: any[]
}

interface CoinbaseRPCResponse {
  jsonrpc: string
  id: number
  result?: any
  error?: {
    code: number
    message: string
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body: CoinbaseRPCRequest = await request.json()

    console.log("Coinbase RPC request:", body)

    const response = await fetch(COINBASE_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${COINBASE_API_KEY}`,
        "User-Agent": "ToadTracker/1.0",
      },
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      throw new Error(`Coinbase API HTTP error: ${response.status} ${response.statusText}`)
    }

    const data: CoinbaseRPCResponse = await response.json()
    console.log("Coinbase RPC response:", data)

    return NextResponse.json(data)
  } catch (error) {
    console.error("Coinbase RPC error:", error)

    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: 1,
        error: {
          code: -32603,
          message: error instanceof Error ? error.message : "Internal error",
        },
      },
      { status: 500 },
    )
  }
}

// Helper function for common RPC calls
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url)
  const method = searchParams.get("method") || "eth_blockNumber"
  const address = searchParams.get("address")
  const contractAddress = searchParams.get("contract")

  try {
    let params: any[] = []

    // Build parameters based on method
    switch (method) {
      case "eth_getBalance":
        if (!address) {
          throw new Error("Address required for eth_getBalance")
        }
        params = [address, "latest"]
        break
      case "eth_call":
        if (!contractAddress || !address) {
          throw new Error("Contract address and target address required for eth_call")
        }
        // ERC20 balanceOf call
        const balanceOfData = "0x70a08231" + address.slice(2).padStart(64, "0")
        params = [
          {
            to: contractAddress,
            data: balanceOfData,
          },
          "latest",
        ]
        break
      case "eth_blockNumber":
      default:
        params = []
        break
    }

    const rpcRequest: CoinbaseRPCRequest = {
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    }

    const response = await fetch(COINBASE_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${COINBASE_API_KEY}`,
        "User-Agent": "ToadTracker/1.0",
      },
      body: JSON.stringify(rpcRequest),
    })

    if (!response.ok) {
      throw new Error(`Coinbase API HTTP error: ${response.status} ${response.statusText}`)
    }

    const data: CoinbaseRPCResponse = await response.json()

    return NextResponse.json({
      success: true,
      method,
      result: data.result,
      error: data.error,
    })
  } catch (error) {
    console.error("Coinbase RPC GET error:", error)

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Internal error",
      },
      { status: 500 },
    )
  }
}
