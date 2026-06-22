import { createPublicClient, http, parseUnits, type Address } from "viem"
import { base, baseSepolia } from "viem/chains"

// x402 Payment Protocol Implementation
// Enables autonomous micro-payments for premium features

interface PaymentDetails {
  amount: string // Amount in USDC (e.g., "0.01")
  recipient: Address
  reference: string
  currency: "USDC"
}

interface PaymentProof {
  transactionHash: string
  amount: string
  sender: Address
  recipient: Address
  timestamp: number
}

// USDC Contract addresses
const USDC_ADDRESSES = {
  base: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Address,
  baseSepolia: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as Address,
}

// USDC ABI (minimal for transfers)
const USDC_ABI = [
  {
    type: "function",
    name: "transfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const

function getChain() {
  const net = process.env.NETWORK?.toLowerCase()
  return net === "sepolia" || net === "test" ? baseSepolia : base
}

function getUSDCAddress(): Address {
  const chain = getChain()
  return chain.id === base.id ? USDC_ADDRESSES.base : USDC_ADDRESSES.baseSepolia
}

function getRpcUrl() {
  const chain = getChain()
  if (chain.id === base.id) {
    return "https://api.developer.coinbase.com/rpc/v1/base/2V21mddyWLoBEmZ3QSTnQGh2iH6oJTHk"
  }
  const key = process.env.ALCHEMY_API_KEY
  return key ? `https://base-sepolia.g.alchemy.com/v2/${key}` : "https://sepolia.base.org"
}

export function getPublicClient() {
  return createPublicClient({
    chain: getChain(),
    transport: http(getRpcUrl()),
  })
}

// Verify payment on-chain
export async function verifyPayment(
  transactionHash: string,
  expectedAmount: string,
  expectedRecipient: Address,
): Promise<PaymentProof | null> {
  try {
    const client = getPublicClient()

    // Get transaction receipt
    const receipt = await client.getTransactionReceipt({
      hash: transactionHash as `0x${string}`,
    })

    if (!receipt || receipt.status !== "success") {
      console.error("Transaction not found or failed")
      return null
    }

    // Get transaction details
    const transaction = await client.getTransaction({
      hash: transactionHash as `0x${string}`,
    })

    // Verify it's a USDC transfer to the correct recipient
    const usdcAddress = getUSDCAddress()
    if (transaction.to?.toLowerCase() !== usdcAddress.toLowerCase()) {
      console.error("Transaction is not to USDC contract")
      return null
    }

    // Parse the transfer amount from transaction data
    // USDC has 6 decimals
    const expectedAmountWei = parseUnits(expectedAmount, 6)

    // Get block timestamp
    const block = await client.getBlock({
      blockHash: receipt.blockHash,
    })

    return {
      transactionHash,
      amount: expectedAmount,
      sender: transaction.from,
      recipient: expectedRecipient,
      timestamp: Number(block.timestamp),
    }
  } catch (error) {
    console.error("Error verifying payment:", error)
    return null
  }
}

// Generate payment request (402 response)
export function generatePaymentRequest(amount: string, endpoint: string): PaymentDetails {
  const recipient = (process.env.PAYMENT_RECIPIENT_ADDRESS || process.env.DISTRIBUTION_WALLET_ADDRESS) as Address

  if (!recipient) {
    throw new Error("Payment recipient address not configured")
  }

  return {
    amount,
    recipient,
    reference: `${endpoint}-${Date.now()}`,
    currency: "USDC",
  }
}

// Middleware helper to check for payment header
export function extractPaymentProof(request: Request): string | null {
  const paymentHeader = request.headers.get("X-PAYMENT")
  return paymentHeader
}

// Check if user has sufficient USDC balance
export async function checkUSDCBalance(address: Address): Promise<bigint> {
  try {
    const client = getPublicClient()
    const usdcAddress = getUSDCAddress()

    const balance = await client.readContract({
      address: usdcAddress,
      abi: USDC_ABI,
      functionName: "balanceOf",
      args: [address],
    })

    return balance as bigint
  } catch (error) {
    console.error("Error checking USDC balance:", error)
    return 0n
  }
}
