"use client"

import { useState, useRef, useEffect } from "react"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import { useAccount } from "wagmi"
import { Button } from "@/components/ui/button"
import { X, Send, Bot, Sparkles, MessageCircle, ArrowLeftRight, Zap, Maximize2, Minimize2 } from "lucide-react"
import { ToadAgentPaywall } from "./toad-agent-paywall"
import { ToadAgentTrade } from "./toad-agent-trade"
import { ToadAgentArmySwap } from "./toad-agent-army-swap"
import { ToolResult } from "./agent/tool-result"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"

type TabType = "chat" | "trade" | "army"

export function ToadAgentChat() {
  const [isOpen, setIsOpen] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [activeTab, setActiveTab] = useState<TabType>("chat")
  const [input, setInput] = useState("")
  const [hasSubscription, setHasSubscription] = useState(false)
  const [isCheckingSubscription, setIsCheckingSubscription] = useState(true)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { address: wagmiAddress, isConnected: wagmiConnected } = useAccount()
  const { sdk, isFarcasterEnvironment } = useFarcasterSDK()
  const [directAddress, setDirectAddress] = useState<string | null>(null)
  
  // Use direct provider address if wagmi doesn't have it (Farcaster context)
  const userAddress = wagmiAddress || directAddress
  const isConnected = wagmiConnected || !!directAddress
  
  // Get wallet address from direct provider for Farcaster/Base App context
  useEffect(() => {
    let mounted = true
    
    const getDirectWalletInfo = async () => {
      if (wagmiAddress) return // Already have address from wagmi

      try {
        // In Farcaster environment, use SDK's getEthereumProvider (doesn't prompt in Farcaster)
        if (isFarcasterEnvironment && sdk?.wallet?.getEthereumProvider) {
          try {
            const provider = await sdk.wallet.getEthereumProvider()
            if (provider?.request) {
              const accounts = await provider.request({ method: 'eth_accounts' })
              if (accounts?.[0] && mounted) {
                setDirectAddress(accounts[0])
                console.log('[v0] Toad chat got wallet from Farcaster SDK:', accounts[0])
                return
              }
            }
          } catch (sdkError) {
            console.log('[v0] Farcaster SDK wallet access failed:', sdkError)
          }
        }
        
        // For Base App/Coinbase/Web: use window.ethereum only (avoids prompts)
        if (typeof window !== 'undefined' && (window as any).ethereum) {
          const provider = (window as any).ethereum
          const accounts = await provider.request({ method: 'eth_accounts' })
          
          if (accounts?.[0] && mounted) {
            setDirectAddress(accounts[0])
            console.log('[v0] Toad chat got wallet from window.ethereum:', accounts[0])
          }
        }
      } catch (error) {
        console.error('[v0] Toad chat failed to get direct wallet info:', error)
      }
    }

    // Slight delay to ensure providers are ready
    const timer = setTimeout(getDirectWalletInfo, 300)
    
    return () => {
      mounted = false
      clearTimeout(timer)
    }
  }, [sdk, wagmiAddress, isFarcasterEnvironment])

  const { messages, sendMessage, status } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/toad-agent",
    }),
    onFinish: ({ message }) => {
      // UIMessage has no `content` field in AI SDK 6 — text lives in `parts`.
      const partCount = Array.isArray(message?.parts) ? message.parts.length : 0
      console.log('[v0] Chat onFinish called:', { role: message?.role, partCount })
    },
    onError: (error) => {
      console.error('[v0] Chat onError:', error)
    },
  })

  const isLoading = status === "streaming" || status === "submitted"

  // Check subscription status when wallet changes
  useEffect(() => {
    const checkSubscription = async () => {
      console.log('[v0] checkSubscription called:', { userAddress, isConnected })
      if (!userAddress || !isConnected) {
        console.log('[v0] No wallet or not connected, skipping subscription check')
        setHasSubscription(false)
        setIsCheckingSubscription(false)
        return
      }

      setIsCheckingSubscription(true)
      try {
        console.log('[v0] Fetching subscription status for:', userAddress)
        const response = await fetch(`/api/agent/subscription-status?wallet=${userAddress}`)
        console.log('[v0] Subscription status API response status:', response.status)
        const data = await response.json()
        console.log('[v0] Subscription status response:', { 
          hasSubscription: data.hasSubscription,
          error: data.error,
          message: data.message 
        })
        setHasSubscription(data.hasSubscription)
      } catch (error) {
        console.error('[v0] Error checking subscription:', error)
        setHasSubscription(false)
      } finally {
        setIsCheckingSubscription(false)
      }
    }

    checkSubscription()
  }, [userAddress, isConnected])

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages])

  // Focus input when chat opens
  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus()
    }
  }, [isOpen])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    console.log('[v0] handleSubmit called:', { 
      input: input.trim(), 
      isLoading, 
      hasSubscription, 
      userAddress,
      wagmiAddress,
      directAddress 
    })
    if (!input.trim() || isLoading || !hasSubscription || !userAddress) {
      console.log('[v0] handleSubmit blocked - missing:', {
        hasInput: !!input.trim(),
        notLoading: !isLoading,
        hasSubscription,
        hasUserAddress: !!userAddress
      })
      return
    }
    console.log('[v0] Sending message to toad-agent API with wallet:', userAddress)
    sendMessage(
      { text: input },
      { body: { walletAddress: userAddress } }
    )
    setInput("")
  }

  // Extract text from message parts
  const getMessageText = (message: typeof messages[0]) => {
    if (!message.parts || !Array.isArray(message.parts)) return ""
    return message.parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text")
      .map((p) => p.text)
      .join("")
  }

  return (
    <>
      {/* Floating Action Button - Toad Bubble with Circumference Label */}
      <div className="fixed bottom-4 left-6 z-50">
        {/* Circumference label */}
        {!isOpen && (
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none w-28 h-28">
            <div className="relative w-full h-full animate-[spin_20s_linear_infinite_reverse]">
              {Array.from("Toad Agent ∅07 • ").map((char, i) => (
                <span
                  key={i}
                  className="absolute left-1/2 top-1/2 text-black font-black"
                  style={{
                    fontSize: '11px',
                    transform: `rotate(${(i * 360) / "Toad Agent ∅07 • ".length}deg) translateY(-52px)`,
                    transformOrigin: '0 0',
                  }}
                >
                  {char}
                </span>
              ))}
            </div>
          </div>
        )}

        <button
          onClick={() => setIsOpen(!isOpen)}
          className={`relative w-14 h-14 rounded-full shadow-2xl transition-all duration-300 flex items-center justify-center group overflow-hidden ${
            isOpen
              ? "bg-zinc-800 hover:bg-zinc-700"
              : "hover:scale-110"
          }`}
          style={!isOpen ? {
            background: 'linear-gradient(145deg, #34d399, #059669)',
            boxShadow: '0 8px 32px rgba(16, 185, 129, 0.4), inset 0 2px 4px rgba(255,255,255,0.3), inset 0 -2px 4px rgba(0,0,0,0.2)',
          } : undefined}
          aria-label={isOpen ? "Close chat" : "Open toad agent chat"}
        >
          {/* 3D Shimmer overlay */}
          {!isOpen && (
            <div
              className="absolute inset-0 rounded-full opacity-60"
              style={{
                background: 'linear-gradient(135deg, rgba(255,255,255,0.4) 0%, transparent 50%, rgba(0,0,0,0.1) 100%)',
              }}
            />
          )}

          {/* Animated shine effect */}
          {!isOpen && (
            <div
              className="absolute inset-0 rounded-full animate-[shimmer_3s_ease-in-out_infinite]"
              style={{
                background: 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.3) 50%, transparent 100%)',
                backgroundSize: '200% 100%',
              }}
            />
          )}

          {isOpen ? (
            <X className="w-5 h-5 text-white" />
          ) : (
            <div className="relative">
              <Bot className="w-7 h-7 text-black drop-shadow-sm" />
              <Sparkles className="w-3 h-3 text-yellow-400 absolute -top-1 -right-1 animate-pulse drop-shadow-lg" />
            </div>
          )}

          {/* Pulse ring when closed */}
          {!isOpen && (
            <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-20" />
          )}
        </button>
      </div>

      {/* Chat Panel */}
      <div
        className={`fixed bottom-24 left-6 z-50 max-w-[calc(100vw-24px)] transition-all duration-300 ${
          isExpanded ? "w-[min(760px,calc(100vw-24px))]" : "w-[360px]"
        } ${
          isOpen
            ? "opacity-100 translate-y-0 pointer-events-auto"
            : "opacity-0 translate-y-4 pointer-events-none"
        }`}
      >
        <div
          className={`bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col transition-all duration-300 ${
            isExpanded ? "h-[min(820px,calc(100vh-140px))]" : "h-[500px] max-h-[70vh]"
          }`}
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-emerald-900/50 to-green-900/50 border-b border-zinc-800 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-500 to-green-600 flex items-center justify-center">
                  <Bot className="w-5 h-5 text-white" />
                </div>
                <span className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-400 rounded-full border-2 border-zinc-900" />
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-white text-sm">toad agent∅07</h3>
                <div className="text-xs text-emerald-400/80 flex items-center gap-1">
                  {isLoading ? (
                    <>
                      <span>Solving</span>
                      <span className="inline-block animate-spin">🌀</span>
                    </>
                  ) : (
                    "online"
                  )}
                </div>
              </div>
              <button
                onClick={() => setIsExpanded((v) => !v)}
                aria-label={isExpanded ? "Shrink the pond" : "Expand the pond"}
                title={isExpanded ? "Shrink" : "Expand"}
                className="hidden text-zinc-500 transition-colors hover:text-emerald-300 sm:block p-1"
              >
                {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                onClick={() => setIsOpen(false)}
                aria-label="Close the toad agent"
                className="text-zinc-500 hover:text-white transition-colors p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            {/* Tabs */}
            {hasSubscription && (
              <div className="flex gap-1 mt-3 bg-zinc-800/50 rounded-lg p-1">
                <button
                  onClick={() => setActiveTab("chat")}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    activeTab === "chat"
                      ? "bg-emerald-600 text-white"
                      : "text-zinc-400 hover:text-white hover:bg-zinc-700/50"
                  }`}
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Chat
                </button>
                <button
                  onClick={() => setActiveTab("trade")}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    activeTab === "trade"
                      ? "bg-emerald-600 text-white"
                      : "text-zinc-400 hover:text-white hover:bg-zinc-700/50"
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  Trade
                </button>
                <button
                  onClick={() => setActiveTab("army")}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    activeTab === "army"
                      ? "bg-emerald-600 text-white"
                      : "text-zinc-400 hover:text-white hover:bg-zinc-700/50"
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  Army
                </button>
              </div>
            )}
          </div>

          {/* Content Area */}
          {!isConnected || isCheckingSubscription ? (
            <div className="flex items-center justify-center h-full">
              <div className="text-center py-8">
                <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-gradient-to-br from-emerald-500/20 to-green-600/20 flex items-center justify-center">
                  <Bot className="w-8 h-8 text-emerald-500" />
                </div>
                <p className="text-zinc-400 text-sm mb-2">
                  {isCheckingSubscription ? "Checking access..." : "Enter swamp to begin"}
                </p>
              </div>
            </div>
          ) : !hasSubscription ? (
            <div className="flex items-center justify-center h-full p-4">
              <ToadAgentPaywall onPaymentComplete={() => setHasSubscription(true)} />
            </div>
          ) : activeTab === "trade" ? (
            <ToadAgentTrade walletAddress={userAddress || null} />
          ) : activeTab === "army" ? (
            <ToadAgentArmySwap walletAddress={userAddress || null} />
          ) : (
            <>
              {/* Chat Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                {messages.length === 0 && (
                  <div className="text-center py-8">
                    <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-gradient-to-br from-emerald-500/20 to-green-600/20 flex items-center justify-center">
                      <Bot className="w-8 h-8 text-emerald-500" />
                    </div>
                    <p className="text-zinc-400 text-sm mb-2">
                      *ribbit* Greetings, pond dweller...
                    </p>
                    <p className="text-zinc-500 text-xs mb-4">
                      This humble toad awaits your questions about the swamp of crypto.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 px-2">
                      {[
                        "What's TOBY worth?",
                        "Show my wallet",
                        "My portfolio breakdown",
                        "My recent transactions",
                        "Is gas high right now?",
                        "My points & rank",
                        "Quote: $50 ETH to TOBY",
                      ].map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => {
                            if (isLoading || !hasSubscription || !userAddress) return
                            sendMessage({ text: suggestion }, { body: { walletAddress: userAddress } })
                          }}
                          disabled={isLoading || !hasSubscription || !userAddress}
                          className="rounded-full border border-zinc-700 bg-zinc-800/60 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-emerald-500/50 hover:text-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((message) => {
                  const text = getMessageText(message)
                  // Tool parts render as rich cards (quotes, swap confirm, etc).
                  const toolParts = (message.parts ?? []).filter((p: any) =>
                    typeof p?.type === "string" && p.type.startsWith("tool-"),
                  )

                  if (message.role === "user") {
                    return (
                      <div key={message.id} className="flex justify-end">
                        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-emerald-600 px-4 py-2.5 text-white">
                          <p className="whitespace-pre-wrap text-sm leading-relaxed">{text}</p>
                        </div>
                      </div>
                    )
                  }

                  return (
                    <div key={message.id} className={isExpanded ? "max-w-[80%]" : "w-full"}>
                      {text && (
                        <div className="mb-1 inline-block max-w-full rounded-2xl rounded-bl-md bg-zinc-800 px-4 py-2.5 text-zinc-100">
                          <p className="whitespace-pre-wrap text-sm leading-relaxed">{text}</p>
                        </div>
                      )}
                      {toolParts.map((p: any, i: number) => (
                        <ToolResult key={`${message.id}-${i}`} part={p} />
                      ))}
                    </div>
                  )
                })}

                {isLoading && messages.length > 0 && messages[messages.length - 1].role === "user" && (
                  <div className="flex justify-start">
                    <div className="bg-zinc-800 rounded-2xl rounded-bl-md px-4 py-3">
                      <div className="flex gap-1.5">
                        <span className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                        <span className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                        <span className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
                      </div>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Chat Input */}
              <form onSubmit={handleSubmit} className="p-3 border-t border-zinc-800 bg-zinc-900/50">
                <div className="flex gap-2">
                  <input
                    ref={inputRef}
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Ask the toad oracle..."
                    disabled={isLoading}
                    className="flex-1 bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/20 disabled:opacity-50 transition-all"
                  />
                  <Button
                    type="submit"
                    disabled={isLoading || !input.trim()}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl px-4 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    <Send className="w-4 h-4" />
                  </Button>
                </div>
                <p className="text-xs text-zinc-600 mt-2 text-center">
                  Not financial advice. Always DYOR.
                </p>
              </form>
            </>
          )}
        </div>
      </div>
    </>
  )
}
