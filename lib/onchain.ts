import { createPublicClient, createWalletClient, http, type Address } from "viem"
import { base, baseSepolia } from "viem/chains"

// Contract ABI (matches contracts/toad-points.sol)
export const TOAD_POINTS_ABI = [
  { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  {
    type: "function",
    name: "points",
    stateMutability: "view",
    inputs: [{ type: "uint256", name: "" }],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "awardPoints",
    stateMutability: "nonpayable",
    inputs: [
      { type: "uint256", name: "fid" },
      { type: "uint256", name: "amount" },
      { type: "string", name: "reason" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "getPointsBatch",
    stateMutability: "view",
    inputs: [{ type: "uint256[]", name: "fids" }],
    outputs: [{ type: "uint256[]" }],
  },
  {
    type: "function",
    name: "totalFids",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "getFids",
    stateMutability: "view",
    inputs: [
      { type: "uint256", name: "offset" },
      { type: "uint256", name: "limit" },
    ],
    outputs: [{ type: "uint256[]" }],
  },
  {
    type: "event",
    name: "PointsAwarded",
    inputs: [
      { indexed: true, type: "uint256", name: "fid" },
      { indexed: false, type: "uint256", name: "amount" },
      { indexed: false, type: "string", name: "reason" },
      { indexed: true, type: "address", name: "caller" },
      { indexed: false, type: "uint256", name: "newTotal" },
    ],
    anonymous: false,
  },
] as const

// Network selection
function getChain() {
  const net = process.env.BASE_NETWORK?.toLowerCase()
  return net === "sepolia" || net === "test" ? baseSepolia : base
}

function getRpcUrl() {
  const key = process.env.ALCHEMY_API_KEY
  const chain = getChain()

  if (chain.id === base.id) {
    // Try Coinbase Base RPC first (free, high uptime, 50 RPS)
    // Coinbase Base RPC (URL embeds the key) comes from env only; else public RPC
    return process.env.COINBASE_RPC_URL || (key ? `https://base-mainnet.g.alchemy.com/v2/${key}` : "https://mainnet.base.org")
  } else {
    return key ? `https://base-sepolia.g.alchemy.com/v2/${key}` : "https://sepolia.base.org"
  }
}

const CONTRACT_ADDRESS = (process.env.TOAD_POINTS_ADDRESS || "").toLowerCase() as Address

export function getPublic() {
  return createPublicClient({
    chain: getChain(),
    transport: http(getRpcUrl()),
  })
}

export function getWallet() {
  const pk = process.env.DISTRIBUTION_WALLET_PRIVATE_KEY
  if (!pk) throw new Error("DISTRIBUTION_WALLET_PRIVATE_KEY is not set")

  return createWalletClient({
    chain: getChain(),
    transport: http(getRpcUrl()),
    account: pk as unknown as Address, // viem accepts private key strings like '0x...'
  })
}

export async function getTotalFids(): Promise<number> {
  if (!CONTRACT_ADDRESS) throw new Error("TOAD_POINTS_ADDRESS not set")
  const pub = getPublic()
  const total = await pub.readContract({
    address: CONTRACT_ADDRESS,
    abi: TOAD_POINTS_ABI,
    functionName: "totalFids",
    args: [],
  })
  // total is bigint
  return Number(total)
}

export async function getFidsPage(offset: number, limit: number): Promise<number[]> {
  if (!CONTRACT_ADDRESS) throw new Error("TOAD_POINTS_ADDRESS not set")
  const pub = getPublic()
  const fids = (await pub.readContract({
    address: CONTRACT_ADDRESS,
    abi: TOAD_POINTS_ABI,
    functionName: "getFids",
    args: [BigInt(offset), BigInt(limit)],
  })) as bigint[]
  return fids.map((b) => Number(b))
}

export async function getPointsBatch(fids: number[]): Promise<number[]> {
  if (!CONTRACT_ADDRESS) throw new Error("TOAD_POINTS_ADDRESS not set")
  const pub = getPublic()
  if (fids.length === 0) return []
  const result = (await pub.readContract({
    address: CONTRACT_ADDRESS,
    abi: TOAD_POINTS_ABI,
    functionName: "getPointsBatch",
    args: [fids.map((f) => BigInt(f))],
  })) as bigint[]
  return result.map((b) => Number(b))
}

export async function getPoints(fid: number): Promise<number> {
  if (!CONTRACT_ADDRESS) throw new Error("TOAD_POINTS_ADDRESS not set")
  const pub = getPublic()
  const value = (await pub.readContract({
    address: CONTRACT_ADDRESS,
    abi: TOAD_POINTS_ABI,
    functionName: "points",
    args: [BigInt(fid)],
  })) as bigint
  return Number(value)
}

export async function awardPoints(fid: number, amount: number, reason: string) {
  if (!CONTRACT_ADDRESS) throw new Error("TOAD_POINTS_ADDRESS not set")
  if (amount <= 0) throw new Error("amount must be > 0")
  const wallet = getWallet()
  const hash = await wallet.writeContract({
    address: CONTRACT_ADDRESS,
    abi: TOAD_POINTS_ABI,
    functionName: "awardPoints",
    args: [BigInt(fid), BigInt(amount), reason],
  })
  return { txHash: hash }
}
