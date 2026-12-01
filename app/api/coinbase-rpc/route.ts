import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"
import { isAllowedRpcMethod, validateRpcRequest } from "@/lib/rpc-allowlist"
import { limitRoute } from "@/lib/route-rate-limit"

// Coinbase Developer Platform configuration
// CDP Node RPC embeds the client key in the URL; COINBASE_RPC_URL overrides it if set.
const CDP_CLIENT_KEY = process.env.COINBASE_CLIENT_KEY || process.env.NEXT_PUBLIC_COINBASE_CLIENT_KEY || ""
const COINBASE_API_URL =
  process.env.COINBASE_RPC_URL || (CDP_CLIENT_KEY ? `https://api.developer.coinbase.com/rpc/v1/base/${CDP_CLIENT_KEY}` : "")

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
  const limited = await limitRoute(request, "coinbase-rpc")
  if (limited) return limited
  if (!COINBASE_API_URL) {
    return NextResponse.json({ error: "Coinbase RPC not configured" }, { status: 503 })
  }
  try {
    const __jb28 = await parseJsonBody(request)
    if (!__jb28.ok) return badJsonResponse()
    const checked = validateRpcRequest(__jb28.data)
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })
    const body = checked.request

    const response = await fetch(COINBASE_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "BushidoToadz/1.0",
      },
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      throw new Error(`Coinbase API HTTP error: ${response.status} ${response.statusText}`)
    }

    const data: CoinbaseRPCResponse = await response.json()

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
  const limited = await limitRoute(request, "coinbase-rpc")
  if (limited) return limited
  if (!COINBASE_API_URL) {
    return NextResponse.json({ error: "Coinbase RPC not configured" }, { status: 503 })
  }
  const { searchParams } = new URL(request.url)
  const method = searchParams.get("method") || "eth_blockNumber"
  const address = searchParams.get("address")
  const contractAddress = searchParams.get("contract")
  if (!isAllowedRpcMethod(method)) return NextResponse.json({ error: "Method not allowed" }, { status: 400 })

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
        "User-Agent": "BushidoToadz/1.0",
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
