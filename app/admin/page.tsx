"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"

interface TokenDistributionStatus {
  configured: boolean
  distributionWallet?: string
  tokenContract?: string
  tokenInfo?: {
    name: string
    symbol: string
    decimals: number
  }
  walletBalance?: string
  ethBalance?: string
  network?: string
  ready?: boolean
  error?: string
}

export default function AdminPage() {
  const [status, setStatus] = useState<TokenDistributionStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [testAddress, setTestAddress] = useState("")
  const [testAmount, setTestAmount] = useState("1.0")
  const [isDistributing, setIsDistributing] = useState(false)
  const [distributionResult, setDistributionResult] = useState<any>(null)

  useEffect(() => {
    fetchDistributionStatus()
  }, [])

  const fetchDistributionStatus = async () => {
    try {
      setIsLoading(true)
      const response = await fetch("/api/token-distribution")
      const data = await response.json()
      setStatus(data)
    } catch (error) {
      console.error("Failed to fetch distribution status:", error)
      setStatus({ configured: false, error: "Failed to fetch status" })
    } finally {
      setIsLoading(false)
    }
  }

  const testTokenDistribution = async () => {
    if (!testAddress || !testAmount) {
      alert("Please enter both address and amount")
      return
    }

    try {
      setIsDistributing(true)
      setDistributionResult(null)

      const response = await fetch("/api/token-distribution", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userAddress: testAddress,
          amount: testAmount,
          reason: "Admin test distribution",
        }),
      })

      const result = await response.json()
      setDistributionResult(result)

      if (result.success) {
        // Refresh status to update wallet balance
        await fetchDistributionStatus()
      }
    } catch (error) {
      console.error("Distribution test failed:", error)
      setDistributionResult({ success: false, error: "Network error" })
    } finally {
      setIsDistributing(false)
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <div>Loading admin panel...</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-black text-white p-5">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-2xl font-bold mb-6">🔧 Bushido Toadz Admin</h1>

        {/* Distribution Status */}
        <div className="bg-gray-900 border border-gray-700 rounded-lg p-4 mb-6">
          <h2 className="text-lg font-semibold mb-4">Token Distribution Status</h2>

          {status?.configured ? (
            <div className="space-y-3">
              <div className={status.ready ? "text-green-400" : "text-yellow-400"}>
                {status.ready ? "✅ Distribution system ready" : "⚠️ Distribution system configured but needs funding"}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div>
                  <strong>Distribution Wallet:</strong>
                  <div className="font-mono text-xs break-all">{status.distributionWallet}</div>
                </div>
                <div>
                  <strong>Token Contract:</strong>
                  <div className="font-mono text-xs break-all">{status.tokenContract}</div>
                </div>
                <div>
                  <strong>Token:</strong>
                  <div>
                    {status.tokenInfo?.name} ({status.tokenInfo?.symbol})
                  </div>
                </div>
                <div>
                  <strong>Token Balance:</strong>
                  <div className={Number(status.walletBalance) > 0 ? "text-green-400" : "text-red-400"}>
                    {status.walletBalance} {status.tokenInfo?.symbol}
                  </div>
                </div>
                <div>
                  <strong>ETH Balance:</strong>
                  <div className={Number(status.ethBalance) > 0 ? "text-green-400" : "text-red-400"}>
                    {status.ethBalance} ETH
                  </div>
                </div>
                <div>
                  <strong>Network:</strong>
                  <div>{status.network}</div>
                </div>
                <div>
                  <strong>Decimals:</strong>
                  <div>{status.tokenInfo?.decimals}</div>
                </div>
              </div>

              {/* Funding Instructions */}
              {!status.ready && (
                <div className="bg-yellow-900 border border-yellow-500 rounded-lg p-3 mt-4">
                  <div className="text-yellow-400 font-semibold mb-2">⚠️ Wallet Needs Funding</div>
                  <div className="text-sm space-y-1">
                    <div>
                      1. Send your tokens to: <span className="font-mono">{status.distributionWallet}</span>
                    </div>
                    <div>2. Send some ETH for gas fees to the same address</div>
                    <div>3. Refresh this page to check status</div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-red-400">
              ❌ Distribution system not configured
              {status?.error && <div className="text-sm mt-2">Error: {status.error}</div>}
            </div>
          )}
        </div>

        {/* Test Distribution */}
        {status?.configured && (
          <div className="bg-gray-900 border border-gray-700 rounded-lg p-4 mb-6">
            <h2 className="text-lg font-semibold mb-4">Test Token Distribution</h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">Recipient Address:</label>
                <input
                  type="text"
                  value={testAddress}
                  onChange={(e) => setTestAddress(e.target.value)}
                  placeholder="0x..."
                  className="w-full px-3 py-2 bg-gray-800 border border-gray-600 rounded text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Amount:</label>
                <input
                  type="number"
                  value={testAmount}
                  onChange={(e) => setTestAmount(e.target.value)}
                  placeholder="1.0"
                  step="0.1"
                  min="0"
                  className="w-full px-3 py-2 bg-gray-800 border border-gray-600 rounded text-white"
                />
              </div>

              <Button
                onClick={testTokenDistribution}
                disabled={isDistributing || !testAddress || !testAmount || !status.ready}
                className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600"
              >
                {isDistributing ? "Distributing..." : "Test Distribution"}
              </Button>
            </div>

            {/* Distribution Result */}
            {distributionResult && (
              <div className="mt-4 p-3 rounded border">
                {distributionResult.success ? (
                  <div className="border-green-500 bg-green-900/20">
                    <div className="text-green-400 font-semibold">✅ Distribution Successful!</div>
                    <div className="text-sm mt-2">
                      <div>Amount: {distributionResult.amount}</div>
                      <div>To: {distributionResult.userAddress}</div>
                      <div>
                        Transaction:{" "}
                        <a
                          href={`https://basescan.org/tx/${distributionResult.transactionHash}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-400 hover:underline"
                        >
                          {distributionResult.transactionHash}
                        </a>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="border-red-500 bg-red-900/20">
                    <div className="text-red-400 font-semibold">❌ Distribution Failed</div>
                    <div className="text-sm mt-2">Error: {distributionResult.error}</div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Wallet Info */}
        <div className="bg-blue-900 border border-blue-500 rounded-lg p-4 mb-6">
          <h2 className="text-lg font-semibold mb-4 text-blue-400">💰 Distribution Wallet Info</h2>
          <div className="space-y-2 text-sm">
            <div>
              <strong>Address:</strong> <span className="font-mono">0xAF3Ef1251132c81decA221561B8E07C78Fe4A146</span>
            </div>
            <div>
              <strong>Token Contract:</strong>{" "}
              <span className="font-mono">0x76f8a1c29f4511933dfd7c890b606d91491f422e</span>
            </div>
            <div>
              <strong>Network:</strong> Base Mainnet
            </div>
            <div className="text-blue-300 mt-3">
              📝 Send your tokens and some ETH for gas to the distribution wallet address above.
            </div>
          </div>
        </div>

        {/* Navigation */}
        <div className="mt-6 flex gap-3">
          <Button onClick={() => (window.location.href = "/")} className="bg-[#06224a] border border-[#e0b23a]/50 hover:bg-[#0a2d5e]">
            ← Back to Main App
          </Button>
          <Button onClick={fetchDistributionStatus} className="bg-gray-600 hover:bg-gray-700">
            🔄 Refresh Status
          </Button>
        </div>
      </div>
    </div>
  )
}
