'use client'

import { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

export default function CheckContractBalance() {
  const [walletAddress, setWalletAddress] = useState<string>('')
  const [ethBalance, setEthBalance] = useState<string>('0')
  const [tokens, setTokens] = useState<Array<{ symbol: string; name: string; address: string; balance: string }>>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const checkBalances = async () => {
    setLoading(true)
    setError(null)
    
    try {
      const res = await fetch('/api/token-distribution')
      const data = await res.json()

      if (data.configured) {
        setWalletAddress(data.distributionWallet || '')
        setEthBalance(data.ethBalance || '0')
        setTokens(data.tokens || [])
      } else {
        setError(data.error || 'Distribution wallet not configured')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to check balances')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    checkBalances()
  }, [])

  const needsFunding = tokens.some(t => parseFloat(t.balance) < 1)

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-3xl font-bold text-white mb-2">ToadTracker Distribution Wallet</h1>
          {walletAddress && (
            <>
              <p className="text-gray-300 font-mono text-sm">{walletAddress}</p>
              <a 
                href={`https://basescan.org/address/${walletAddress}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300 text-sm"
              >
                View on BaseScan
              </a>
            </>
          )}
        </div>

        <Card className="p-6 bg-slate-800/50 border-slate-700">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-xl font-semibold text-white">Token Balances</h2>
            <Button onClick={checkBalances} disabled={loading}>
              {loading ? 'Checking...' : 'Refresh'}
            </Button>
          </div>

          {error && (
            <div className="bg-red-500/20 border border-red-500 text-red-200 p-3 rounded mb-4">
              {error}
            </div>
          )}

          {walletAddress && (
            <div className="flex justify-between items-center p-3 bg-slate-900/50 rounded mb-3">
              <div className="font-medium text-white">ETH (for gas)</div>
              <div className={`text-lg font-bold ${parseFloat(ethBalance) > 0.001 ? 'text-green-400' : 'text-red-400'}`}>
                {parseFloat(ethBalance).toFixed(6)}
              </div>
            </div>
          )}

          <div className="space-y-3">
            {tokens.map((token) => {
              const hasBalance = parseFloat(token.balance) > 0
              
              return (
                <div key={token.symbol} className="flex justify-between items-center p-3 bg-slate-900/50 rounded">
                  <div>
                    <div className="font-medium text-white">{token.name} ({token.symbol})</div>
                    <div className="text-xs text-gray-400 font-mono">{token.address}</div>
                  </div>
                  <div className={`text-lg font-bold ${hasBalance ? 'text-green-400' : 'text-red-400'}`}>
                    {parseFloat(token.balance).toFixed(2)}
                  </div>
                </div>
              )
            })}
          </div>

          {needsFunding && tokens.length > 0 && (
            <div className="mt-6 p-4 bg-yellow-500/20 border border-yellow-500 rounded">
              <h3 className="font-bold text-yellow-200 mb-2">Wallet Needs Funding</h3>
              <p className="text-yellow-100 text-sm mb-3">
                Low or zero token balances. Users cannot claim tokens until you fund this wallet.
              </p>
              {walletAddress && (
                <div className="text-xs text-yellow-200 space-y-1">
                  <p><strong>How to fund:</strong></p>
                  <p>1. Send tokens TO: {walletAddress}</p>
                  <p>2. Also ensure some ETH is available for gas fees</p>
                  <p>3. Refresh this page to verify</p>
                </div>
              )}
            </div>
          )}

          {!needsFunding && tokens.length > 0 && (
            <div className="mt-6 p-4 bg-green-500/20 border border-green-500 rounded">
              <h3 className="font-bold text-green-200 mb-2">Wallet is Ready</h3>
              <p className="text-green-100 text-sm">
                Distribution wallet has tokens available for users to claim.
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
