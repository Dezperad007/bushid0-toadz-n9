"use client"

import { useState, useEffect } from "react"
import { Loader2, Check, Coins, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"

interface DustToken {
  address: string
  symbol: string
  name: string
  balance: string
  balanceUSD: number
  decimals: number
  logo?: string
  selected: boolean
}

interface ToadAgentArmySwapProps {
  walletAddress: string | null
}

export function ToadAgentArmySwap({ walletAddress }: ToadAgentArmySwapProps) {
  const [dustTokens, setDustTokens] = useState<DustToken[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isFetching, setIsFetching] = useState(false)
  const [outputToken, setOutputToken] = useState<"USDC" | "ETH">("USDC")
  const [error, setError] = useState<string | null>(null)
  const [txStatus, setTxStatus] = useState<string | null>(null)
  const { sdk } = useFarcasterSDK()

  const DUST_THRESHOLD_USD = 100 // Tokens under $100 are considered dust (increased)

  // Fetch wallet token balances
  useEffect(() => {
    const fetchDustTokens = async () => {
      if (!walletAddress) return
      
      setIsFetching(true)
      setError(null)
      
      try {
        // Fetch Base tokens
        const response = await fetch(`/api/wallet/tokens?address=${walletAddress}`)
        const data = await response.json()
        
        if (data.error) {
          setError(data.error)
          return
        }

        // Filter to dust tokens (under threshold, exclude native ETH/stables, include all memecoins)
        const dust = data.tokens
          .filter((t: any) => {
            // Always include small cap tokens and memecoins
            const isMemeOrSmallCap = ['TOBY', 'TABOSHI', 'PATIENCE', 'BRETT', 'DEGEN', 'TOSHI', 'HIGHER', 'AERO', 'WELL'].includes(t.symbol)
            
            // Exclude native tokens and stables from dust sweep
            const isNativeOrStable = ['ETH', 'USDC', 'USDT', 'DAI', 'USDbC', 'WETH', 'cbETH', 'rETH'].includes(t.symbol)
            
            if (isNativeOrStable) return false
            if (isMemeOrSmallCap && t.balanceUSD > 0.001) return true
            
            return t.balanceUSD < DUST_THRESHOLD_USD && t.balanceUSD > 0.01
          })
          .map((t: any) => ({ ...t, selected: true }))
          .sort((a: DustToken, b: DustToken) => b.balanceUSD - a.balanceUSD)

        setDustTokens(dust)
      } catch (err) {
        console.error("Fetch error:", err)
        setError("Failed to fetch tokens")
      } finally {
        setIsFetching(false)
      }
    }

    fetchDustTokens()
  }, [walletAddress])

  const toggleToken = (address: string) => {
    setDustTokens(prev => 
      prev.map(t => 
        t.address === address ? { ...t, selected: !t.selected } : t
      )
    )
  }

  const selectAll = () => {
    setDustTokens(prev => prev.map(t => ({ ...t, selected: true })))
  }

  const deselectAll = () => {
    setDustTokens(prev => prev.map(t => ({ ...t, selected: false })))
  }

  const selectedTokens = dustTokens.filter(t => t.selected)
  const totalValue = selectedTokens.reduce((sum, t) => sum + t.balanceUSD, 0)

  const handleArmySwap = async () => {
    if (!walletAddress || selectedTokens.length === 0) return
    
    setIsLoading(true)
    setError(null)
    setTxStatus("Preparing batch swap...")
    
    try {
      // Get provider
      let provider
      if (sdk?.wallet?.getEthereumProvider) {
        provider = await sdk.wallet.getEthereumProvider()
      } else if (typeof window !== "undefined" && (window as any).ethereum) {
        provider = (window as any).ethereum
      }

      if (!provider) {
        throw new Error("No wallet provider found")
      }

      // Process each token sequentially
      for (let i = 0; i < selectedTokens.length; i++) {
        const token = selectedTokens[i]
        setTxStatus(`Swapping ${token.symbol} (${i + 1}/${selectedTokens.length})...`)

        // Build real router calldata. The previous implementation called
        // /api/swap/execute, which hit the sunset 0x v1 endpoint (now 404) with
        // an API key that was never configured — so every swap here failed.
        const response = await fetch("/api/swap/build", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            wallet: walletAddress,
            sellToken: token.address,
            buyToken: outputToken === "USDC"
              ? "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
              : "ETH",
            amount: token.balance,
          }),
        })

        const data = await response.json()

        if (!response.ok || data.error) {
          console.error(`Swap error for ${token.symbol}:`, data.error)
          continue // Skip failed tokens
        }

        if (Array.isArray(data.txs) && data.txs.length > 0) {
          try {
            // data.txs is ordered: approval (when needed) then the swap
            for (const tx of data.txs) {
              if (tx.kind === "approve") {
                setTxStatus(`Approving ${token.symbol}...`)
              }
              await provider.request({
                method: "eth_sendTransaction",
                params: [{
                  from: walletAddress,
                  to: tx.to,
                  data: tx.data,
                  value: tx.value ?? "0x0",
                }],
              })
              if (tx.kind === "approve") {
                await new Promise(r => setTimeout(r, 2000))
              }
            }
          } catch (txErr: any) {
            console.error(`Tx error for ${token.symbol}:`, txErr.message)
            // Continue with next token
          }
        }
      }

      setTxStatus("Army swap complete!")
      
      // Refresh token list after a delay
      setTimeout(() => {
        setTxStatus(null)
        // Re-fetch tokens
      }, 3000)

    } catch (err: any) {
      console.error("Army swap error:", err)
      setError(err.message || "Batch swap failed")
    } finally {
      setIsLoading(false)
    }
  }

  if (!walletAddress) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-6">
        <Coins className="w-10 h-10 text-zinc-600 mb-3" />
        <p className="text-zinc-400 text-xs">Connect wallet to sweep dust</p>
      </div>
    )
  }

  if (isFetching) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-6">
        <Loader2 className="w-6 h-6 text-emerald-500 animate-spin mb-3" />
        <p className="text-zinc-400 text-xs">Scanning for dust...</p>
      </div>
    )
  }

  return (
    <div className="p-3 space-y-2.5 h-full flex flex-col overflow-hidden">
      {/* Header - Compact */}
      <div className="flex items-center justify-between flex-shrink-0">
        <div>
          <h3 className="text-xs font-medium text-white flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-yellow-400" />
            Army Swap
          </h3>
          <p className="text-[10px] text-zinc-500">Sweep tokens into {outputToken}</p>
        </div>
        
        {/* Output Token Toggle - Smaller */}
        <div className="flex bg-zinc-800 rounded-md p-0.5">
          <button
            onClick={() => setOutputToken("USDC")}
            className={`px-2 py-0.5 text-[10px] rounded transition-colors ${
              outputToken === "USDC" 
                ? "bg-emerald-600 text-white" 
                : "text-zinc-400 hover:text-white"
            }`}
          >
            USDC
          </button>
          <button
            onClick={() => setOutputToken("ETH")}
            className={`px-2 py-0.5 text-[10px] rounded transition-colors ${
              outputToken === "ETH" 
                ? "bg-emerald-600 text-white" 
                : "text-zinc-400 hover:text-white"
            }`}
          >
            ETH
          </button>
        </div>
      </div>
      
      {/* Cross-chain toggle - hidden until Ethereum RPC is available */}
      {/* TODO: Re-enable when we have reliable cross-chain support */}

      {/* Token List - Scrollable */}
      <div className="flex-1 overflow-y-auto space-y-1.5 min-h-0 max-h-[200px]">
        {dustTokens.length === 0 ? (
          <div className="text-center py-6">
            <Coins className="w-8 h-8 text-zinc-600 mx-auto mb-2" />
            <p className="text-zinc-400 text-xs">No dust tokens found</p>
            <p className="text-zinc-600 text-[10px]">Tokens under ${DUST_THRESHOLD_USD} appear here</p>
          </div>
        ) : (
          <>
            {/* Select All / Deselect All */}
            <div className="flex gap-2 text-[10px] flex-shrink-0">
              <button onClick={selectAll} className="text-emerald-400 hover:text-emerald-300">
                Select All
              </button>
              <span className="text-zinc-600">|</span>
              <button onClick={deselectAll} className="text-zinc-400 hover:text-zinc-300">
                Deselect All
              </button>
            </div>

            {dustTokens.map((token) => (
              <button
                key={token.address}
                onClick={() => toggleToken(token.address)}
                className={`w-full flex items-center gap-2 p-2 rounded-lg transition-all ${
                  token.selected 
                    ? "bg-emerald-900/30 border border-emerald-700/50" 
                    : "bg-zinc-800/50 border border-transparent hover:border-zinc-700"
                }`}
              >
                <div className={`w-4 h-4 rounded flex items-center justify-center transition-colors flex-shrink-0 ${
                  token.selected 
                    ? "bg-emerald-600" 
                    : "border border-zinc-600"
                }`}>
                  {token.selected && <Check className="w-2.5 h-2.5 text-white" />}
                </div>
                
                <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center overflow-hidden flex-shrink-0">
                  {token.logo ? (
                    <img src={token.logo} alt={token.symbol} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[10px] text-zinc-400">{token.symbol.slice(0, 2)}</span>
                  )}
                </div>
                
                <div className="flex-1 text-left min-w-0">
                  <p className="text-xs font-medium text-white truncate">{token.symbol}</p>
                  <p className="text-[10px] text-zinc-500">{parseFloat(token.balance).toFixed(4)}</p>
                </div>
                
                <div className="text-right flex-shrink-0">
                  <p className="text-xs text-emerald-400 font-medium">${token.balanceUSD.toFixed(2)}</p>
                </div>
              </button>
            ))}
          </>
        )}
      </div>

      {/* Error - Compact */}
      {error && (
        <div className="bg-red-900/20 border border-red-900/50 rounded-md px-2 py-1 flex-shrink-0">
          <p className="text-[10px] text-red-400">{error}</p>
        </div>
      )}

      {/* Status - Compact */}
      {txStatus && (
        <div className="bg-emerald-900/20 border border-emerald-900/50 rounded-md px-2 py-1 flex-shrink-0">
          <p className="text-[10px] text-emerald-400 flex items-center gap-1.5">
            <Loader2 className="w-2.5 h-2.5 animate-spin" />
            {txStatus}
          </p>
        </div>
      )}

      {/* Summary & Execute - Compact */}
      {selectedTokens.length > 0 && (
        <div className="space-y-2 flex-shrink-0 pt-1 border-t border-zinc-800">
          <div className="flex justify-between text-xs">
            <span className="text-zinc-400">{selectedTokens.length} tokens</span>
            <span className="text-emerald-400 font-medium">${totalValue.toFixed(2)}</span>
          </div>
          
          <Button
            onClick={handleArmySwap}
            disabled={isLoading || selectedTokens.length === 0}
            className="w-full bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white font-medium py-2.5 rounded-lg disabled:opacity-50 text-xs"
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Zap className="w-3 h-3 mr-1.5" />
                Sweep to {outputToken}
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  )
}
