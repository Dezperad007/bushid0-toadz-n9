"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useCoinbaseBalances } from "@/hooks/use-coinbase-balances"
import { SafeAreaWrapper } from "@/components/safe-area-wrapper"

export default function CoinbaseTestPage() {
  const [testAddress, setTestAddress] = useState("0x742d35Cc6634C0532925a3b8D4C9db96C4b4d8b6")
  const coinbaseBalances = useCoinbaseBalances()

  const handleTestFetch = async () => {
    if (!testAddress) {
      alert("Please enter a wallet address")
      return
    }

    await coinbaseBalances.fetchBalances(testAddress)
  }

  const formatBalance = (balance: string, symbol: string): string => {
    const num = Number(balance)
    if (num === 0) return `0 ${symbol}`
    if (num >= 1000000000) return `${(num / 1000000000).toFixed(2)}B ${symbol}`
    if (num >= 1000000) return `${(num / 1000000).toFixed(2)}M ${symbol}`
    if (num >= 1000) return `${(num / 1000).toFixed(2)}K ${symbol}`
    if (num >= 1) return `${num.toFixed(4)} ${symbol}`
    return `${num.toFixed(8)} ${symbol}`
  }

  return (
    <SafeAreaWrapper>
      <div className="min-h-screen bg-black p-4">
        <div className="max-w-4xl mx-auto space-y-6">
          <Card className="bg-[#001F3F] border-[#7B61FF] text-white">
            <CardHeader>
              <CardTitle className="text-center">🔵 Coinbase Developer Platform Test</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-2">
                <Input
                  value={testAddress}
                  onChange={(e) => setTestAddress(e.target.value)}
                  placeholder="Enter wallet address to test..."
                  className="bg-gray-800 border-gray-600 text-white"
                />
                <Button
                  onClick={handleTestFetch}
                  disabled={coinbaseBalances.isLoading}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  {coinbaseBalances.isLoading ? "Loading..." : "Test Fetch"}
                </Button>
              </div>

              {coinbaseBalances.error && (
                <div className="p-3 bg-red-900 border border-red-600 rounded text-red-200">
                  <strong>Error:</strong> {coinbaseBalances.error}
                </div>
              )}

              {coinbaseBalances.userAddress && (
                <div className="space-y-4">
                  <div className="p-3 bg-gray-800 rounded">
                    <h3 className="font-semibold mb-2">📊 Balance Results</h3>
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <span>Address:</span>
                        <span className="font-mono text-xs">
                          {coinbaseBalances.userAddress.slice(0, 6)}...{coinbaseBalances.userAddress.slice(-4)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Block Number:</span>
                        <span>{coinbaseBalances.blockNumber}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>ETH Balance:</span>
                        <span className="text-blue-400">{formatBalance(coinbaseBalances.ethBalance, "ETH")}</span>
                      </div>
                      {coinbaseBalances.tobyBalance && (
                        <div className="flex justify-between">
                          <span>TOBY Balance:</span>
                          <span className="text-blue-400">
                            {formatBalance(coinbaseBalances.tobyBalance.balance, coinbaseBalances.tobyBalance.symbol)}
                          </span>
                        </div>
                      )}
                      {coinbaseBalances.taboshiBalance && (
                        <div className="flex justify-between">
                          <span>TABOSHI Balance:</span>
                          <span className="text-green-400">
                            {formatBalance(
                              coinbaseBalances.taboshiBalance.balance,
                              coinbaseBalances.taboshiBalance.symbol,
                            )}
                          </span>
                        </div>
                      )}
                      {coinbaseBalances.lastUpdated && (
                        <div className="flex justify-between">
                          <span>Last Updated:</span>
                          <span className="text-gray-400">{coinbaseBalances.lastUpdated.toLocaleTimeString()}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {coinbaseBalances.logs.length > 0 && (
                    <div className="p-3 bg-gray-900 rounded">
                      <h3 className="font-semibold mb-2">📝 API Logs</h3>
                      <div className="space-y-1 text-xs font-mono max-h-40 overflow-y-auto">
                        {coinbaseBalances.logs.map((log, index) => (
                          <div key={index} className="text-gray-300">
                            {log}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="text-center">
                <Button onClick={() => (window.location.href = "/")} className="bg-purple-600 hover:bg-purple-700">
                  ← Back to Toad Tracker
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-[#001F3F] border-[#7B61FF] text-white">
            <CardHeader>
              <CardTitle>🔧 Coinbase Developer Platform Info</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div>
                <strong>API Endpoint:</strong>
                <div className="font-mono text-xs bg-gray-800 p-2 rounded mt-1">
                  https://api.developer.coinbase.com/rpc/v1/base/2V21mddyWLoBEmZ3QSTnQGh2iH6oJTHk
                </div>
              </div>
              <div>
                <strong>Key ID:</strong>
                <div className="font-mono text-xs bg-gray-800 p-2 rounded mt-1">
                  c55a6adc-0d13-44cd-94df-daa9243b85c2
                </div>
              </div>
              <div>
                <strong>Features:</strong>
                <ul className="list-disc list-inside mt-1 space-y-1">
                  <li>Direct Base network RPC calls</li>
                  <li>ERC20 token balance queries</li>
                  <li>ETH balance checking</li>
                  <li>Block number retrieval</li>
                  <li>Smart contract interactions</li>
                </ul>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </SafeAreaWrapper>
  )
}
