'use client'

import { useState, useEffect } from 'react'
import { useAccount } from 'wagmi'
import { encodeFunctionData, parseUnits } from 'viem'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { TOAD_AGENT_SUBSCRIPTION_CONFIG_FALLBACK, type ToadAgentSubscriptionConfig } from '@/lib/toad-agent-config'
import { useFarcasterSDK } from '@/hooks/use-farcaster-sdk'

// USDC ERC20 transfer ABI (minimal)
const USDC_ABI = [
  {
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    name: 'transfer',
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const

interface ToadAgentPaywallProps {
  onPaymentComplete?: (txHash: string) => void
}

export function ToadAgentPaywall({ onPaymentComplete }: ToadAgentPaywallProps) {
  const { sdk } = useFarcasterSDK()
  const { address: wagmiAddress, isConnected: wagmiConnected, chainId: wagmiChainId } = useAccount()
  const [isProcessing, setIsProcessing] = useState(false)
  const [paymentStatus, setPaymentStatus] = useState<string>('')
  const [config, setConfig] = useState<ToadAgentSubscriptionConfig | null>(null)
  const [configError, setConfigError] = useState<string>('')
  const [directAddress, setDirectAddress] = useState<string | null>(null)
  const [directChainId, setDirectChainId] = useState<number | null>(null)

  // Use direct provider address if wagmi doesn't have it
  const userAddress = wagmiAddress || directAddress
  const isConnected = wagmiConnected || !!directAddress
  const chainId = wagmiChainId || directChainId

  // Try to get wallet info from direct provider (for Farcaster context)
  useEffect(() => {
    const getDirectWalletInfo = async () => {
      if (wagmiAddress) return // Already have address from wagmi

      try {
        // Try Farcaster SDK first
        if (sdk?.wallet?.getEthereumProvider) {
          const provider = await sdk.wallet.getEthereumProvider()
          if (provider?.request) {
            const accounts = await provider.request({ method: 'eth_accounts' })
            if (accounts?.[0]) {
              setDirectAddress(accounts[0])
              const chainIdHex = await provider.request({ method: 'eth_chainId' })
              setDirectChainId(parseInt(chainIdHex, 16))
              console.log('[v0] Got wallet from Farcaster SDK:', accounts[0])
              return
            }
          }
        }

        // Try window.ethereum
        if (typeof window !== 'undefined' && (window as any).ethereum) {
          const provider = (window as any).ethereum
          const accounts = await provider.request({ method: 'eth_accounts' })
          if (accounts?.[0]) {
            setDirectAddress(accounts[0])
            const chainIdHex = await provider.request({ method: 'eth_chainId' })
            setDirectChainId(parseInt(chainIdHex, 16))
            console.log('[v0] Got wallet from window.ethereum:', accounts[0])
          }
        }
      } catch (error) {
        console.error('[v0] Failed to get direct wallet info:', error)
      }
    }

    getDirectWalletInfo()
  }, [sdk, wagmiAddress])

  // Fetch config on mount
  useEffect(() => {
    const fetchConfig = async () => {
      try {
        const response = await fetch('/api/agent/config')
        if (!response.ok) {
          throw new Error('Failed to fetch configuration')
        }
        const data = await response.json()
        setConfig(data)
        console.log('[v0] Config loaded:', data)
      } catch (error) {
        console.error('[v0] Config fetch error:', error)
        setConfigError('Payment configuration unavailable. Please try again later.')
      }
    }
    fetchConfig()
  }, [])

  const handleSubscribe = async () => {
    if (!config) {
      setPaymentStatus('Loading payment configuration...')
      return
    }

    if (!userAddress || !isConnected) {
      setPaymentStatus('Please connect your wallet first')
      return
    }

    if (chainId !== config.chainId) {
      setPaymentStatus(`Please switch to Base network (Chain ID: ${config.chainId})`)
      return
    }

    if (!config.recipientAddress) {
      setPaymentStatus('Payment recipient not configured. Please try again later.')
      return
    }

    setIsProcessing(true)
    setPaymentStatus('Initiating USDC transfer...')

    try {
      const amountInUnits = parseUnits(
        config.priceInUsdc.toString(),
        config.usdcDecimals
      )

      console.log('[v0] Sending USDC payment:', {
        to: config.recipientAddress,
        amount: amountInUnits.toString(),
        usdc: config.usdcAddress,
        from: userAddress,
      })

      // Encode the transfer function call
      const data = encodeFunctionData({
        abi: USDC_ABI,
        functionName: 'transfer',
        args: [config.recipientAddress as `0x${string}`, amountInUnits],
      })

      let txHash: string | null = null

      // Try Farcaster SDK provider first (works better in MiniApp context)
      if (sdk?.wallet?.getEthereumProvider) {
        try {
          const provider = await sdk.wallet.getEthereumProvider()
          if (provider?.request) {
            console.log('[v0] Using Farcaster SDK provider for transaction')
            txHash = await provider.request({
              method: 'eth_sendTransaction',
              params: [{
                from: userAddress,
                to: config.usdcAddress,
                data: data,
                value: '0x0',
              }],
            })
            console.log('[v0] Transaction submitted via Farcaster SDK:', txHash)
          }
        } catch (farcasterError) {
          console.error('[v0] Farcaster SDK transaction failed:', farcasterError)
          // Fall through to try window.ethereum
        }
      }

      // Fallback to window.ethereum
      if (!txHash && typeof window !== 'undefined' && (window as any).ethereum) {
        try {
          const provider = (window as any).ethereum
          console.log('[v0] Using window.ethereum provider for transaction')
          txHash = await provider.request({
            method: 'eth_sendTransaction',
            params: [{
              from: userAddress,
              to: config.usdcAddress,
              data: data,
              value: '0x0',
            }],
          })
          console.log('[v0] Transaction submitted via window.ethereum:', txHash)
        } catch (windowError) {
          console.error('[v0] window.ethereum transaction failed:', windowError)
          throw windowError
        }
      }

      if (!txHash) {
        throw new Error('No wallet provider available to send transaction')
      }

      setPaymentStatus('Payment submitted! Waiting for confirmation...')

      // Poll for transaction receipt
      const pollForReceipt = async (hash: string, maxAttempts = 60) => {
        for (let i = 0; i < maxAttempts; i++) {
          await new Promise(r => setTimeout(r, 2000)) // Wait 2 seconds
          
          try {
            // Try to get receipt via provider
            let receipt = null
            
            if (sdk?.wallet?.getEthereumProvider) {
              try {
                const provider = await sdk.wallet.getEthereumProvider()
                receipt = await provider.request({
                  method: 'eth_getTransactionReceipt',
                  params: [hash],
                })
              } catch {}
            }
            
            if (!receipt && typeof window !== 'undefined' && (window as any).ethereum) {
              receipt = await (window as any).ethereum.request({
                method: 'eth_getTransactionReceipt',
                params: [hash],
              })
            }

            if (receipt) {
              console.log('[v0] Transaction confirmed:', receipt)
              return receipt
            }
          } catch (error) {
            // Continue polling
          }
          
          setPaymentStatus(`Waiting for confirmation... (${i + 1}/${maxAttempts})`)
        }
        
        throw new Error('Transaction confirmation timeout')
      }

      const receipt = await pollForReceipt(txHash)

      if (receipt.status === '0x1' || receipt.status === 1) {
        // Success! Record in database
        await recordPayment(txHash)
      } else {
        throw new Error('Transaction failed on-chain')
      }

    } catch (error: any) {
      console.error('[v0] Payment error:', error)
      let errorMessage = 'Unknown error'
      
      if (error?.message) {
        if (error.message.includes('rejected') || error.message.includes('denied')) {
          errorMessage = 'Transaction was rejected'
        } else if (error.message.includes('insufficient')) {
          errorMessage = 'Insufficient USDC balance'
        } else {
          errorMessage = error.message.slice(0, 100)
        }
      }
      
      setPaymentStatus(`Error: ${errorMessage}`)
      setIsProcessing(false)
    }
  }

  const recordPayment = async (txHash: string) => {
    if (!config || !userAddress) return

    try {
      setPaymentStatus('Recording subscription...')
      const response = await fetch('/api/agent/record-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletAddress: userAddress,
          txHash,
          amount: config.priceInBaseUnits,
        }),
      })

      const result = await response.json()
      if (result.success) {
        setPaymentStatus('✓ Subscription activated! Refreshing...')
        setTimeout(() => {
          window.location.reload()
        }, 1500)
        onPaymentComplete?.(txHash)
      } else {
        setPaymentStatus(`Error: ${result.error}`)
        setIsProcessing(false)
      }
    } catch (error) {
      console.error('[v0] Recording payment error:', error)
      setPaymentStatus('Error recording subscription. Please contact support.')
      setIsProcessing(false)
    }
  }

  if (configError) {
    return (
      <Card className="w-full max-w-sm p-6 bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-900 border-emerald-900/50">
        <div className="text-center space-y-4">
          <h3 className="text-lg font-bold text-red-400">Configuration Error</h3>
          <p className="text-sm text-slate-300">{configError}</p>
        </div>
      </Card>
    )
  }

  if (!config) {
    return (
      <Card className="w-full max-w-sm p-6 bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-900 border-emerald-900/50">
        <div className="text-center space-y-4">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500" />
          <p className="text-sm text-slate-300">Loading payment details...</p>
        </div>
      </Card>
    )
  }

  const feeAmount = (
    config.priceInUsdc *
    (config.feePercentage / 100)
  ).toFixed(2)

  return (
    <Card className="w-full max-w-sm p-6 bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-900 border-emerald-900/50">
      <div className="space-y-4">
        <div className="text-center">
          <h3 className="text-xl font-bold text-emerald-300 mb-2">Unlock toad agent∅07</h3>
          <p className="text-sm text-slate-300">Subscribe for unlimited agent access</p>
          <p className="text-xs text-emerald-400/70 mt-1">Auto-expires after {config.durationDays} days</p>
        </div>

        <div className="bg-slate-800/50 rounded-lg p-4 space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-slate-400">Subscription</span>
            <span className="text-emerald-300 font-mono">{config.priceInUsdc} USDC</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-slate-400">Duration</span>
            <span className="text-slate-200">{config.durationDays} days</span>
          </div>
          <div className="flex justify-between text-xs pt-2 border-t border-slate-700">
            <span className="text-slate-500">Platform fee ({config.feePercentage}%)</span>
            <span className="text-slate-400">~{feeAmount} USDC</span>
          </div>
        </div>

        {!isConnected ? (
          <Button 
            onClick={async () => {
              try {
                // Try Farcaster SDK first
                if (sdk?.wallet?.getEthereumProvider) {
                  const provider = await sdk.wallet.getEthereumProvider()
                  if (provider?.request) {
                    const accounts = await provider.request({ method: 'eth_requestAccounts' })
                    if (accounts?.[0]) {
                      setDirectAddress(accounts[0])
                      const chainIdHex = await provider.request({ method: 'eth_chainId' })
                      setDirectChainId(parseInt(chainIdHex, 16))
                      return
                    }
                  }
                }
                // Try window.ethereum
                if (typeof window !== 'undefined' && (window as any).ethereum) {
                  const accounts = await (window as any).ethereum.request({ method: 'eth_requestAccounts' })
                  if (accounts?.[0]) {
                    setDirectAddress(accounts[0])
                    const chainIdHex = await (window as any).ethereum.request({ method: 'eth_chainId' })
                    setDirectChainId(parseInt(chainIdHex, 16))
                  }
                }
              } catch (err: any) {
                setPaymentStatus(err.message?.includes('rejected') ? 'Connection cancelled' : 'Failed to connect')
              }
            }}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            Connect Wallet to Subscribe
          </Button>
        ) : chainId !== config.chainId ? (
          <Button 
            onClick={async () => {
              try {
                const targetChainHex = '0x' + config.chainId.toString(16)
                const provider = sdk?.wallet?.getEthereumProvider 
                  ? await sdk.wallet.getEthereumProvider() 
                  : (window as any).ethereum
                
                if (provider?.request) {
                  try {
                    await provider.request({
                      method: 'wallet_switchEthereumChain',
                      params: [{ chainId: targetChainHex }],
                    })
                    setDirectChainId(config.chainId)
                  } catch (switchErr: any) {
                    if (switchErr.code === 4902) {
                      await provider.request({
                        method: 'wallet_addEthereumChain',
                        params: [{
                          chainId: targetChainHex,
                          chainName: 'Base',
                          nativeCurrency: { name: 'Ethereum', symbol: 'ETH', decimals: 18 },
                          rpcUrls: ['https://mainnet.base.org'],
                          blockExplorerUrls: ['https://basescan.org'],
                        }],
                      })
                      setDirectChainId(config.chainId)
                    }
                  }
                }
              } catch (err: any) {
                setPaymentStatus('Failed to switch network')
              }
            }}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white"
          >
            Switch to Base Network
          </Button>
        ) : (
          <Button
            onClick={handleSubscribe}
            disabled={isProcessing}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {isProcessing
              ? 'Processing...'
              : `Pay ${config.priceInUsdc} USDC`}
          </Button>
        )}

        {paymentStatus && (
          <div className="text-xs text-center text-slate-300 mt-2">
            {paymentStatus}
          </div>
        )}

        <p className="text-xs text-slate-500 text-center">
          Powered by toad agent∅07 • Your wisdom keeper in the crypto swamp
        </p>
      </div>
    </Card>
  )
}
