"use client"

import { useState, useEffect } from "react"
import { ArrowDownUp, Loader2, ChevronDown, TrendingUp, TrendingDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import useSWR from "swr"

// Comprehensive Base tokens list - Popular + Bushido Toadz ecosystem
const POPULAR_TOKENS = [
  // Native & Wrapped
  { symbol: "ETH", name: "Ethereum", address: "0x0000000000000000000000000000000000000000", decimals: 18, logo: "https://assets.coingecko.com/coins/images/279/small/ethereum.png" },
  { symbol: "WETH", name: "Wrapped ETH", address: "0x4200000000000000000000000000000000000006", decimals: 18, logo: "https://assets.coingecko.com/coins/images/2518/small/weth.png" },
  // Stablecoins
  { symbol: "USDC", name: "USD Coin", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, logo: "https://assets.coingecko.com/coins/images/6319/small/usdc.png" },
  { symbol: "USDbC", name: "USD Base Coin", address: "0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA", decimals: 6, logo: "https://assets.coingecko.com/coins/images/6319/small/usdc.png" },
  { symbol: "DAI", name: "Dai", address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", decimals: 18, logo: "https://assets.coingecko.com/coins/images/9956/small/dai-multi-collateral-mcd.png" },
  // Bushido Toadz Ecosystem
  { symbol: "TOBY", name: "Toby", address: "0xb8d98a102b0079b69ffbc760c8d857a31653e56e", decimals: 18, logo: "/toby-logo.png" },
  // NOTE: these two were previously WRONG. 0x0c03ce…639f7b is the TIG token,
  // and 0xc7ed5c…aaa50a has no tradeable Base pair at all — selecting
  // "TABOSHI" here used to buy a completely different asset. Addresses below
  // are verified on-chain and match the claim/registry contracts.
  { symbol: "TABOSHI", name: "Taboshi", address: "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f", decimals: 18, logo: "/taboshi-logo.png" },
  { symbol: "PATIENCE", name: "Patience", address: "0x6D96f18F00B815B2109A3766E79F6A7aD7785624", decimals: 18, logo: "/patience-logo.png" },
  // Popular Base Memecoins
  { symbol: "BRETT", name: "Brett", address: "0x532f27101965dd16442E59d40670FaF5eBB142E4", decimals: 18, logo: "https://assets.coingecko.com/coins/images/35529/small/brett.png" },
  { symbol: "DEGEN", name: "Degen", address: "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed", decimals: 18, logo: "https://assets.coingecko.com/coins/images/34515/small/degen.png" },
  { symbol: "TOSHI", name: "Toshi", address: "0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4", decimals: 18, logo: "https://assets.coingecko.com/coins/images/31126/small/toshi.png" },
  { symbol: "HIGHER", name: "Higher", address: "0x0578d8A44db98B23BF096A382e016e29a5Ce0ffe", decimals: 18, logo: "https://assets.coingecko.com/coins/images/36084/small/higher.png" },
  // DeFi Tokens
  { symbol: "AERO", name: "Aerodrome", address: "0x940181a94A35A4569E4529A3CDfB74e38FD98631", decimals: 18, logo: "https://assets.coingecko.com/coins/images/31745/small/aero.png" },
  { symbol: "WELL", name: "Moonwell", address: "0xA88594D404727625A9437C3f886C7643872296AE", decimals: 18, logo: "https://assets.coingecko.com/coins/images/26132/small/well.png" },
  // Liquid Staking
  { symbol: "cbETH", name: "Coinbase ETH", address: "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22", decimals: 18, logo: "https://assets.coingecko.com/coins/images/27008/small/cbeth.png" },
  { symbol: "rETH", name: "Rocket Pool ETH", address: "0xB6fe221Fe9EeF5aBa221c348bA20A1Bf5e73624c", decimals: 18, logo: "https://assets.coingecko.com/coins/images/20764/small/reth.png" },
]

// Fetcher for SWR
const fetcher = (url: string) => fetch(url).then(r => r.json())

interface ToadAgentTradeProps {
  walletAddress: string | null
}

export function ToadAgentTrade({ walletAddress }: ToadAgentTradeProps) {
  const [fromToken, setFromToken] = useState(POPULAR_TOKENS[0])
  const [toToken, setToToken] = useState(POPULAR_TOKENS[1])
  const [fromAmount, setFromAmount] = useState("")
  const [toAmount, setToAmount] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [isQuoting, setIsQuoting] = useState(false)
  const [showFromTokens, setShowFromTokens] = useState(false)
  const [showToTokens, setShowToTokens] = useState(false)
  const [quote, setQuote] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)
  const [txStatus, setTxStatus] = useState<'pending' | 'preconfirmed' | 'confirmed' | null>(null)
  const [swapProvider, setSwapProvider] = useState<string | null>(null) // Track which provider is used
  const { sdk } = useFarcasterSDK()
  
  // Fetch live prices
  const { data: priceData } = useSWR(
    '/api/market-data?symbols=ETH,USDC,WETH&marketData=false',
    fetcher,
    { refreshInterval: 30000 } // Refresh every 30s
  )
  
  // Fetch user's wallet token balances
  const { data: walletTokens } = useSWR(
    walletAddress ? `/api/wallet/tokens?address=${walletAddress}` : null,
    fetcher,
    { refreshInterval: 60000 } // Refresh every 60s
  )
  
  // Get balance for a specific token
  const getTokenBalance = (tokenAddress: string) => {
    if (!walletTokens?.tokens) return null
    const token = walletTokens.tokens.find((t: any) => 
      t.address.toLowerCase() === tokenAddress.toLowerCase() ||
      (tokenAddress === "0x0000000000000000000000000000000000000000" && t.symbol === "ETH")
    )
    return token ? { balance: parseFloat(token.balance), balanceUSD: token.balanceUSD } : null
  }

  // Fetch quote when amount changes
  useEffect(() => {
    const fetchQuote = async () => {
      if (!fromAmount || parseFloat(fromAmount) <= 0) {
        setToAmount("")
        setQuote(null)
        return
      }

      setIsQuoting(true)
      setError(null)
      
      try {
        // Real routed quote (KyberSwap) — the old /api/swap/quote only returned
        // a DexScreener price *estimate* with no router calldata, so the swap
        // could never actually execute.
        const params = new URLSearchParams({
          sellToken: fromToken.symbol,
          buyToken: toToken.symbol,
          amount: fromAmount,
        })

        const response = await fetch(`/api/swap/route-quote?${params}`)
        const data = await response.json()

        if (!response.ok || data.error || !data.quote) {
          setError(data.error || "No route found for this pair")
          setToAmount("")
          setQuote(null)
          setSwapProvider(null)
        } else {
          setToAmount(Number(data.quote.buy.amount).toFixed(6))
          setQuote(data.quote)
          setSwapProvider("kyberswap")
        }
      } catch (err) {
        console.error("Quote error:", err)
        setError("Failed to get quote")
        setSwapProvider(null)
      } finally {
        setIsQuoting(false)
      }
    }

    const debounce = setTimeout(fetchQuote, 500)
    return () => clearTimeout(debounce)
  }, [fromAmount, fromToken, toToken])

  const handleSwapTokens = () => {
    const temp = fromToken
    setFromToken(toToken)
    setToToken(temp)
    setFromAmount(toAmount)
    setToAmount(fromAmount)
  }

  const handleTrade = async () => {
    if (!walletAddress || !quote) return
    
    setIsLoading(true)
    setError(null)
    
    try {
      // Build the real router calldata (handles ERC-20 approval first when needed)
      const response = await fetch("/api/swap/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wallet: walletAddress,
          routeSummary: quote.routeSummary,
          sellToken: fromToken.symbol,
          buyToken: toToken.symbol,
          amount: fromAmount,
        }),
      })

      const data = await response.json()

      if (!response.ok || data.error) {
        setError(data.error || "Could not build this swap")
      } else if (Array.isArray(data.txs) && data.txs.length > 0) {
        // Send transaction via wallet
        let provider
        if (sdk?.wallet?.getEthereumProvider) {
          provider = await sdk.wallet.getEthereumProvider()
        } else if (typeof window !== "undefined" && (window as any).ethereum) {
          provider = (window as any).ethereum
        }

        if (provider) {
          // Approval (if present) must land before the swap
          let txHash: string = ""
          for (const tx of data.txs) {
            txHash = await provider.request({
              method: "eth_sendTransaction",
              params: [{
                from: walletAddress,
                to: tx.to,
                data: tx.data,
                value: tx.value ?? "0x0",
              }],
            })
            console.log("[v0] Sent", tx.kind ?? "tx", txHash)
          }

          console.log('[v0] Transaction submitted:', txHash)
          setTxHash(txHash)
          setTxStatus('pending')

          // Poll Flashblocks status instead of waiting for receipt
          let pollCount = 0
          const pollInterval = setInterval(async () => {
            try {
              const statusRes = await fetch(`/api/swap/status?hash=${txHash}`)
              const statusData = await statusRes.json()
              
              if (statusData.status === 'preconfirmed' || statusData.status === 'confirmed') {
                console.log('[v0] Transaction', statusData.status)
                setTxStatus(statusData.status as any)
                clearInterval(pollInterval)
                
                // Reset form on success
                setFromAmount("")
                setToAmount("")
                setQuote(null)
              }

              pollCount++
              if (pollCount > 10) {
                console.log('[v0] Max polls reached, clearing')
                clearInterval(pollInterval)
              }
            } catch (err) {
              console.error('[v0] Poll error:', err)
            }
          }, 200) // Poll every 200ms (Flashblock interval)
        }
      }
    } catch (err: any) {
      console.error("Trade error:", err)
      setError(err.message || "Trade failed")
    } finally {
      setIsLoading(false)
    }
  }

  const TokenSelector = ({ 
    token, 
    onSelect, 
    isOpen, 
    setIsOpen,
    excludeToken 
  }: { 
    token: typeof POPULAR_TOKENS[0]
    onSelect: (t: typeof POPULAR_TOKENS[0]) => void
    isOpen: boolean
    setIsOpen: (v: boolean) => void
    excludeToken: typeof POPULAR_TOKENS[0]
  }) => {
    const [search, setSearch] = useState("")
    
    const filteredTokens = POPULAR_TOKENS
      .filter(t => t.address !== excludeToken.address)
      .filter(t => 
        search === "" || 
        t.symbol.toLowerCase().includes(search.toLowerCase()) ||
        t.name.toLowerCase().includes(search.toLowerCase())
      )
    
    return (
      <div className="relative flex-shrink-0">
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-1.5 bg-zinc-700 hover:bg-zinc-600 rounded-lg px-2 py-1.5 transition-colors"
        >
          <img src={token.logo} alt={token.symbol} className="w-4 h-4 rounded-full" />
          <span className="text-xs font-medium text-white">{token.symbol}</span>
          <ChevronDown className="w-3 h-3 text-zinc-400" />
        </button>
        
        {isOpen && (
          <div className="absolute top-full mt-1 right-0 bg-zinc-800 border border-zinc-700 rounded-lg shadow-xl z-50 min-w-[160px] max-h-[280px] overflow-hidden flex flex-col">
            {/* Search input */}
            <div className="p-1.5 border-b border-zinc-700">
              <input
                type="text"
                placeholder="Search..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full bg-zinc-900 text-xs text-white px-2 py-1 rounded outline-none placeholder-zinc-500"
                autoFocus
              />
            </div>
            {/* Token list */}
            <div className="overflow-y-auto flex-1 max-h-[200px]">
              {filteredTokens.map((t) => (
                <button
                  key={t.address}
                  onClick={() => { onSelect(t); setIsOpen(false); setSearch("") }}
                  className="flex items-center gap-1.5 w-full px-2 py-1.5 hover:bg-zinc-700 transition-colors"
                >
                  <img src={t.logo} alt={t.symbol} className="w-4 h-4 rounded-full" />
                  <div className="flex-1 text-left">
                    <span className="text-xs text-white block">{t.symbol}</span>
                    <span className="text-[10px] text-zinc-500 block truncate">{t.name}</span>
                  </div>
                </button>
              ))}
              {filteredTokens.length === 0 && (
                <div className="px-2 py-3 text-center">
                  <p className="text-[10px] text-zinc-500">No tokens found</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }

  // Helper to get price info
  const getTokenPrice = (symbol: string) => {
    return priceData?.prices?.[symbol] || null
  }

  return (
    <div className="p-3 space-y-2.5 overflow-y-auto max-h-[400px]">
      {/* Live Price Header - Compact */}
      {priceData?.prices?.ETH && (
        <div className="flex items-center justify-between bg-zinc-800/50 rounded-lg px-2.5 py-1.5">
          <div className="flex items-center gap-1.5">
            <img src="https://assets.coingecko.com/coins/images/279/small/ethereum.png" alt="ETH" className="w-4 h-4" />
            <span className="text-xs text-white font-medium">ETH</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-white">${priceData.prices.ETH.price.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
            <span className={`text-[10px] flex items-center ${priceData.prices.ETH.change24h >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {priceData.prices.ETH.change24h >= 0 ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
              {Math.abs(priceData.prices.ETH.change24h).toFixed(1)}%
            </span>
          </div>
        </div>
      )}
      
      {/* From Token - Compact */}
      <div className="bg-zinc-800 rounded-xl p-3">
        <div className="flex justify-between items-center">
          <span className="text-[10px] text-zinc-500 uppercase tracking-wide">You pay</span>
          {(() => {
            const bal = getTokenBalance(fromToken.address)
            return bal ? (
              <button 
                onClick={() => setFromAmount(bal.balance.toFixed(6))}
                className="text-[10px] text-zinc-400 hover:text-emerald-400 transition-colors"
              >
                Bal: {bal.balance.toFixed(4)} (${bal.balanceUSD.toFixed(2)})
              </button>
            ) : null
          })()}
        </div>
        <div className="flex items-center gap-2 mt-1">
          <input
            type="number"
            value={fromAmount}
            onChange={(e) => setFromAmount(e.target.value)}
            placeholder="0.0"
            className="flex-1 bg-transparent text-xl font-medium text-white outline-none placeholder-zinc-600 min-w-0"
          />
          <TokenSelector
            token={fromToken}
            onSelect={setFromToken}
            isOpen={showFromTokens}
            setIsOpen={setShowFromTokens}
            excludeToken={toToken}
          />
        </div>
      </div>

      {/* Swap Button - Smaller */}
      <div className="flex justify-center -my-1 relative z-10">
        <button
          onClick={handleSwapTokens}
          className="w-8 h-8 bg-zinc-700 hover:bg-zinc-600 border-2 border-zinc-900 rounded-lg flex items-center justify-center transition-colors"
        >
          <ArrowDownUp className="w-3.5 h-3.5 text-white" />
        </button>
      </div>

      {/* To Token - Compact */}
      <div className="bg-zinc-800 rounded-xl p-3">
        <div className="flex justify-between items-center">
          <span className="text-[10px] text-zinc-500 uppercase tracking-wide">You receive</span>
          {isQuoting && <Loader2 className="w-2.5 h-2.5 text-zinc-500 animate-spin" />}
        </div>
        <div className="flex items-center gap-2 mt-1">
          <input
            type="text"
            value={toAmount}
            readOnly
            placeholder="0.0"
            className="flex-1 bg-transparent text-xl font-medium text-white outline-none placeholder-zinc-600 min-w-0"
          />
          <TokenSelector
            token={toToken}
            onSelect={setToToken}
            isOpen={showToTokens}
            setIsOpen={setShowToTokens}
            excludeToken={fromToken}
          />
        </div>
      </div>

      {/* Provider Badge - Shows which swap service is being used */}
      {swapProvider && (
        <div className="bg-zinc-800/50 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
          <span className="text-[10px] text-zinc-500">Price from</span>
          <div className="flex items-center gap-1.5">
            <span className={`text-xs font-medium px-2 py-0.5 rounded ${
              swapProvider === "dexscreener-estimate"
                ? "bg-blue-900/50 text-blue-400"
                : "bg-zinc-700 text-zinc-300"
            }`}>
              {swapProvider === "dexscreener-estimate" ? "DexScreener" : "0x"}
            </span>
            {swapProvider === "dexscreener-estimate" && (
              <span className="text-[10px] text-blue-400 font-medium">Estimate</span>
            )}
          </div>
        </div>
      )}
      
      {/* Error - Compact */}
      {error && (
        <div className="bg-red-900/20 border border-red-900/50 rounded-lg px-2 py-1.5">
          <p className="text-[10px] text-red-400">{error}</p>
        </div>
      )}

      {/* Trade Button - Smaller */}
      <Button
        onClick={handleTrade}
        disabled={!walletAddress || !quote || isLoading || !fromAmount}
        className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-medium py-3 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed text-sm"
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : !walletAddress ? (
          "Connect Wallet"
        ) : !fromAmount ? (
          "Enter Amount"
        ) : !quote ? (
          "Getting Quote..."
        ) : (
          "Swap"
        )}
      </Button>

      <p className="text-[10px] text-zinc-600 text-center">
        Powered by DexScreener + Uniswap
      </p>
    </div>
  )
}
