"use client"

import { vaultOwnerHeaders } from "@/lib/vault-owner-client"
import { authFetch } from "@/lib/auth-fetch"
import { ensureWalletSession } from "@/lib/siwe-message"
import { useState, useRef, useEffect, useContext } from "react"
import Image from "next/image"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport } from "ai"
import { Button } from "@/components/ui/button"
import {
  X,
  Send,
  Square,
  MessageCircle,
  ArrowLeftRight,
  Zap,
  Maximize2,
  Minimize2,
  RotateCcw,
  TriangleAlert,
  Wallet,
  LineChart,
  Gem,
  Scroll,
} from "lucide-react"
import { ToadAgentTrade } from "./toad-agent-trade"
import { WalletPanel } from "./wallet/wallet-panel"
import { WalletWelcome } from "./wallet/wallet-welcome"
import { PrivyBridgeContext } from "@/lib/privy/react-context"
import { ToadAgentArmySwap } from "./toad-agent-army-swap"
import { AdvisoryInfoButton } from "@/components/agent/advisory-info-button"
import { ToolResult } from "./agent/tool-result"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { useAppWallet } from "@/components/wallet/app-wallet-provider"
import { useDraggableBubble } from "@/hooks/use-draggable-bubble"
import { PrivyRoutingModeContext } from "@/lib/privy/routing-mode"
import { isGamePlaying, subscribeGamePlaying } from "@/lib/game-play-presence"
import { isShareModalOpen, subscribeShareModal } from "@/lib/share-modal-presence"
import { SafeMarkdown } from "@/components/agent/safe-markdown"

type TabType = "wallet" | "chat" | "trade" | "army"

const AVATAR_SRC = "/images/toad-agent-007-avatar.jpg"
const BACKDROP_SRC = "/images/toad-agent-007-crystal.jpg"
const ORBIT_LABEL = "Toad Agent ∅07 • "

/** Grouped starter prompts shown on the empty state; a flat subset lives above the input. */
const CAPABILITIES: { label: string; icon: typeof Wallet; prompts: string[] }[] = [
  {
    label: "Markets",
    icon: LineChart,
    prompts: ["What's TOBY worth?", "Ecosystem stats", "What is PATIENCE?", "Is gas high?"],
  },
  {
    label: "Holdings",
    icon: Wallet,
    prompts: ["How's my portfolio?", "How much TOBY do I have?", "My recent transactions"],
  },
  {
    label: "Trade",
    icon: ArrowLeftRight,
    prompts: ["Quote $50 ETH → TOBY", "Quote 0.01 ETH → TABOSHI", "Set up 0.005 ETH → TOBY", "What is BUSHID0TOADZ7?"],
  },
  {
    label: "Toadgang",
    icon: Gem,
    prompts: ["My NFT vault", "My points & rank", "Leaderboard", "Today's lore scroll"],
  },
]

const QUICK_ASKS = [
  "What's TOBY worth?",
  "How's my portfolio?",
  "Set up 0.005 ETH → TOBY",
  "My NFT vault",
  "Leaderboard",
  "Today's lore scroll",
]

export function ToadAgentChat() {
  const [isOpen, setIsOpen] = useState(false)
  const routingMode = useContext(PrivyRoutingModeContext)
  const bubble = useDraggableBubble()
  const bubbleHigh = typeof window !== "undefined" && bubble.pos.bottom > window.innerHeight / 2
  const [isExpanded, setIsExpanded] = useState(false)
  const [activeTab, setActiveTab] = useState<TabType>("chat")
  const [viewportBox, setViewportBox] = useState<{ height: number; offsetTop: number; keyboard: boolean } | null>(null)
  const bridge = useContext(PrivyBridgeContext)
  const [input, setInput] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { sdk, isFarcasterEnvironment } = useFarcasterSDK()
  // Shared with the header and every other page: one wallet, one connect/switch/disconnect.
  const appWallet = useAppWallet()
  const userAddress = appWallet.address
  const isConnected = !!userAddress

  // Fade the floating bubble while the page scrolls so it never sits on top of card text.
  const [scrolling, setScrolling] = useState(false)
  const [gamePlaying, setGamePlayingState] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  useEffect(() => {
    const sync = () => setGamePlayingState(isGamePlaying())
    sync()
    return subscribeGamePlaying(sync)
  }, [])
  useEffect(() => {
    const sync = () => setShareModalOpen(isShareModalOpen())
    sync()
    return subscribeShareModal(sync)
  }, [])
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    const onScroll = () => {
      setScrolling(true)
      clearTimeout(t)
      t = setTimeout(() => setScrolling(false), 900)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      clearTimeout(t)
    }
  }, [])

  // Latest auth context for the chat transport (created once by useChat).
  const authRef = useRef<{ sdk: any; inFarcaster: boolean; address: string | null }>({
    sdk: null,
    inFarcaster: false,
    address: null,
  })
  authRef.current = { sdk, inFarcaster: !!isFarcasterEnvironment, address: userAddress || null }

  /** Signed request: Quick Auth in Farcaster, SIWE session elsewhere (asks the wallet to sign once if needed). */
  const agentFetch = async (url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const a = authRef.current
    const target = String(url)
    const res = await authFetch(a.inFarcaster ? a.sdk : null, target, init ?? {})
    if (res.status !== 401 || a.inFarcaster || !a.address) return res
    try {
      const { getSigningProvider } = await import("@/lib/wallet-tx")
      const provider = await getSigningProvider(a.inFarcaster ? a.sdk : null)
      if (!provider?.request) return res
      await ensureWalletSession(provider, a.address)
    } catch (e) {
      console.warn("[toad-agent] wallet sign-in skipped:", e instanceof Error ? e.message : e)
      return res
    }
    return authFetch(null, target, init ?? {})
  }

  const { messages, sendMessage, status, stop, setMessages, error, regenerate } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/toad-agent",
      // Lets the agent see the same saved-wallet list as the vault.
      headers: () => vaultOwnerHeaders(),
      fetch: agentFetch as typeof fetch,
      body: () => ({ walletAddress: authRef.current.address }),
    }),
    onError: (err) => {
      console.error("[v0] Chat onError:", err)
    },
  })

  const isLoading = status === "streaming" || status === "submitted"

  // A switch in the header or the wallet itself must refresh this pond: drop the
  // previous wallet's chat so we never talk or sign as the old address.
  const lastPondRef = useRef<string | null>(null)
  useEffect(() => {
    const next = userAddress?.toLowerCase() ?? null
    if (lastPondRef.current && lastPondRef.current !== next) {
      setMessages([])
      setInput("")
    }
    lastPondRef.current = next
  }, [userAddress, setMessages])


  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    // Scroll only the message list (scrollIntoView also scrolls the page on mobile).
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" })
  }, [messages, isLoading])

  // Escape closes the panel
  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [isOpen])

  // Focus input when chat opens
  useEffect(() => {
    if (isOpen && activeTab === "chat") {
      inputRef.current?.focus()
    }
  }, [isOpen, activeTab])

  // Keep the mobile drawer inside the visual viewport when the keyboard opens.
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const sync = () =>
      setViewportBox({
        height: vv.height,
        offsetTop: vv.offsetTop,
        keyboard: window.innerHeight - vv.height > 80,
      })
    sync()
    vv.addEventListener("resize", sync)
    vv.addEventListener("scroll", sync)
    return () => {
      vv.removeEventListener("resize", sync)
      vv.removeEventListener("scroll", sync)
    }
  }, [])

  const ask = (text: string) => {
    if (!text.trim() || isLoading || !userAddress) return
    sendMessage({ text }, { body: { walletAddress: userAddress } })
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!input.trim() || isLoading || !userAddress) return
    ask(input)
    setInput("")
  }

  const clearChat = () => {
    if (isLoading) stop()
    setMessages([])
  }

  // Extract text from message parts
  const getMessageText = (message: (typeof messages)[0]) => {
    if (!message.parts || !Array.isArray(message.parts)) return ""
    return message.parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text")
      .map((p) => p.text)
      .join("")
  }

  const shortAddress = userAddress ? `${userAddress.slice(0, 6)}…${userAddress.slice(-4)}` : null

  // Hide only during a live Super Toby run and claim/share modals, so /game
  // visitors can still ask about scoring rules before or after a run.
  if (gamePlaying || shareModalOpen) return null

  return (
    <>
      {/* Floating bubble: agent portrait with the orbiting label */}
      <div
        className={`fixed z-[9990] select-none transition-[left,right,bottom,opacity] duration-300 ${scrolling && !isOpen && !bubble.dragging ? "opacity-30" : "opacity-100"} ${bubble.dragging ? "cursor-grabbing" : "cursor-grab"}`}
        style={bubble.style}
        {...bubble.handlers}
        onDragStart={(e) => e.preventDefault()}
      >
        {!isOpen && (
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2">
            <div className="relative h-full w-full animate-[spin_20s_linear_infinite_reverse] motion-reduce:animate-none">
              {Array.from(ORBIT_LABEL).map((char, i) => (
                <span
                  key={i}
                  className="absolute left-1/2 top-1/2 font-mono text-[11px] font-bold text-[#e0b23a] [text-shadow:0_0_6px_rgba(0,0,0,0.9)]"
                  style={{
                    transform: `rotate(${(i * 360) / ORBIT_LABEL.length}deg) translateY(-52px)`,
                    transformOrigin: "0 0",
                  }}
                >
                  {char}
                </span>
              ))}
            </div>
          </div>
        )}

        <button
          onClick={bubble.guardClick(() => setIsOpen(!isOpen))}
          title="Tap to chat · drag to move"
          className={`group relative flex h-14 w-14 items-center justify-center overflow-hidden rounded-full transition-all duration-300 ${
            isOpen
              ? "bg-[#001F3F] shadow-xl hover:bg-[#0b2d57]"
              : "ring-2 ring-[#e0b23a]/80 shadow-[0_0_28px_rgba(22,82,240,0.55)] hover:scale-110 hover:shadow-[0_0_40px_rgba(224,178,58,0.55)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#e0b23a]"
          }`}
          aria-label={isOpen ? "Close chat" : "Open toad agent chat"}
        >
          {isOpen ? (
            <X className="h-5 w-5 text-white" />
          ) : (
            <>
              <Image
                src={AVATAR_SRC}
                alt="Toad Agent 007"
                draggable={false}
                fill
                sizes="56px"
                priority
                className="object-cover transition-transform duration-500 group-hover:scale-110"
              />
              <span className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-b from-transparent via-transparent to-[#0d3a6a]/50" />
            </>
          )}
        </button>

        {!isOpen && (
          <span className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-[#e0b23a]/40 animate-ping motion-reduce:animate-none [animation-duration:2.4s]" />
        )}
      </div>

      {/* Chat Panel */}
      <div
        role="dialog"
        aria-label="toad agent 007 chat"
        aria-hidden={!isOpen}
        inert={!isOpen}
        className={`fixed left-3 right-3 z-[9989] origin-bottom transition-all duration-300 ease-out motion-reduce:transition-none ${
          bubble.pos.side === "right" ? "sm:left-auto sm:right-6" : "sm:left-6 sm:right-auto"
        } ${
          isExpanded ? "sm:w-[min(760px,calc(100vw-48px))]" : "sm:w-[370px]"
        } ${isOpen ? "pointer-events-auto translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-4 scale-95 opacity-0"}`}
        style={
          viewportBox?.keyboard
            ? {
                top: viewportBox.offsetTop + 8,
                bottom: "auto",
                maxHeight: Math.max(240, viewportBox.height - 16),
                height: Math.max(240, viewportBox.height - 16),
              }
            : bubbleHigh
              ? { top: `calc(100dvh - ${bubble.pos.bottom}px + 0.75rem)` }
              : { bottom: `calc(max(${bubble.pos.bottom}px, env(safe-area-inset-bottom)) + 4.5rem)` }
        }
      >
        <div
          className={`flex flex-col overflow-hidden rounded-2xl border border-[#e0b23a]/25 bg-[#000d1a] shadow-[0_24px_80px_rgba(0,0,0,0.6),0_0_0_1px_rgba(224,178,58,0.08)] transition-all duration-300 ${
            viewportBox?.keyboard
              ? "h-full max-h-full"
              : isExpanded
                ? "h-[calc(100dvh-7rem)] sm:h-[min(820px,calc(100dvh-140px))]"
                : "h-[calc(100dvh-8rem)] max-h-[600px] sm:h-[540px] sm:max-h-[72vh]"
          }`}
        >
          {/* Header */}
          <div className="border-b border-[#e0b23a]/15 bg-gradient-to-r from-[#e0b23a]/15 via-[#001126] to-[#000d1a] px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="relative h-10 w-10 shrink-0">
                <div className="relative h-10 w-10 overflow-hidden rounded-full ring-1 ring-[#e0b23a]/50">
                  <Image src={AVATAR_SRC} alt="Toad Agent" fill sizes="40px" className="object-cover" />
                </div>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#000d1a] ${
                    isLoading ? "bg-amber-400 animate-pulse" : "bg-[#e0b23a]"
                  }`}
                />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-semibold text-white">toad agent∅07</h3>
                <div className="flex items-center gap-2 whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.16em] text-[#e0b23a]/80">
                  <span className="truncate">{isLoading ? "Consulting" : "Core active"}</span>
                  {shortAddress && (
                    <>
                      <span className="text-[#e0b23a]">|</span>
                      <span className="normal-case tracking-normal text-zinc-500">{shortAddress}</span>
                    </>
                  )}
                </div>
              </div>
              <AdvisoryInfoButton />
              {messages.length > 0 && activeTab === "chat" && (
                <button
                  onClick={clearChat}
                  aria-label="Clear the conversation"
                  title="New conversation"
                  className="-my-1.5 inline-flex h-11 w-11 items-center justify-center text-zinc-500 transition-colors hover:text-[#e0b23a]"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
              <button
                onClick={() => setIsExpanded((v) => !v)}
                aria-label={isExpanded ? "Shrink the pond" : "Expand the pond"}
                title={isExpanded ? "Shrink" : "Expand"}
                className="-my-1.5 hidden h-11 w-11 items-center justify-center text-zinc-500 transition-colors hover:text-[#e0b23a] sm:inline-flex"
              >
                {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                onClick={() => setIsOpen(false)}
                aria-label="Close the toad agent"
                className="-my-1.5 inline-flex h-11 w-11 items-center justify-center text-zinc-500 transition-colors hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Tabs */}
            {isConnected && (
              <div role="tablist" aria-label="Toad agent sections" className="mt-3 grid grid-cols-4 gap-1 rounded-lg bg-[#001126]/80 p-1 ring-1 ring-[#e0b23a]/15">
                {(
                  [
                    { id: "wallet", label: "Wallet", Icon: Wallet },
                    { id: "chat", label: "Chat", Icon: MessageCircle },
                    { id: "trade", label: "Trade", Icon: ArrowLeftRight },
                    { id: "army", label: "Toad Army", Icon: Zap },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === id}
                    onClick={() => setActiveTab(id)}
                    className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1 text-[11px] font-medium leading-tight transition-colors ${
                      activeTab === id
                        ? "bg-[#e0b23a] text-[#001F3F] shadow-[0_0_14px_rgba(224,178,58,0.35)]"
                        : "text-[#c9d6ea] hover:bg-[#001F3F] hover:text-[#ffe9a8]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="max-w-full truncate whitespace-nowrap">{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Content Area */}
          {!isConnected ? (
            <div className="relative min-h-0 flex-1">
              <Backdrop />
              <div className="relative h-full">
                <WalletWelcome
                  avatarSrc={AVATAR_SRC}
                  canCreate={routingMode === "privy" && bridge.enabled}
                  onCreate={() => bridge.login()}
                  onConnect={() => appWallet.requestConnect()}
                />
              </div>
            </div>
          ) : activeTab === "wallet" ? (
            <div className="min-h-0 flex-1">
              <WalletPanel address={userAddress!} onSwap={() => setActiveTab("trade")} onAsk={() => setActiveTab("chat")} />
            </div>
          ) : activeTab === "trade" ? (
            <ToadAgentTrade walletAddress={userAddress || null} />
          ) : activeTab === "army" ? (
            <ToadAgentArmySwap walletAddress={userAddress || null} />
          ) : (
            <>
              {/* Chat Messages */}
              <div className="relative flex-1 overflow-hidden">
                <Backdrop />
                <div className="scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent relative flex h-full flex-col gap-4 overflow-y-auto overscroll-contain p-4" ref={scrollRef} aria-live="polite" aria-busy={isLoading}>
                  {messages.length === 0 && (
                    <div className="flex flex-col items-center gap-3 pt-2 pb-4 text-center">
                      <div>
                        <p className="text-sm text-zinc-100">*ribbit* Greetings, pond dweller...</p>
                        <p className="mt-1 text-xs text-zinc-400 text-pretty">
                          Prices, holdings, a swap you confirm, the leaderboard and the lore — ask away.
                        </p>
                      </div>
                      <div className={`grid w-full gap-2 ${isExpanded ? "grid-cols-2" : "grid-cols-1"}`}>
                        {CAPABILITIES.map(({ label, icon: Icon, prompts }) => (
                          <div
                            key={label}
                            className="rounded-xl border border-[#e0b23a]/15 bg-[#000d1a]/70 p-3 text-left backdrop-blur-sm"
                          >
                            <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-[#e0b23a]/90">
                              <Icon className="h-3 w-3" />
                              {label}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {prompts.map((prompt) => (
                                <button
                                  key={prompt}
                                  type="button"
                                  onClick={() => ask(prompt)}
                                  disabled={isLoading}
                                  className="inline-flex min-h-11 max-w-full items-center rounded-full border border-[#e0b23a]/30 bg-[#001126]/80 px-3 py-2 text-[11px] text-zinc-300 transition-colors hover:border-[#e0b23a]/60 hover:text-[#e0b23a] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {prompt}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {messages.map((message) => {
                    const text = getMessageText(message)
                    // Tool parts render as rich cards (quotes, swap confirm, etc).
                    const toolParts = (message.parts ?? []).filter(
                      (p: any) => typeof p?.type === "string" && p.type.startsWith("tool-"),
                    )

                    if (message.role === "user") {
                      return (
                        <div key={message.id} className="flex justify-end">
                          <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[#e0b23a] px-4 py-2.5 text-[#001F3F] shadow-[0_4px_20px_rgba(224,178,58,0.25)]">
                            <p className="whitespace-pre-wrap text-sm leading-relaxed">{text}</p>
                          </div>
                        </div>
                      )
                    }

                    return (
                      <div key={message.id} className={`flex gap-2 ${isExpanded ? "max-w-[85%]" : "w-full"}`}>
                        <div className="relative mt-1 h-6 w-6 shrink-0 overflow-hidden rounded-full ring-1 ring-[#e0b23a]/40">
                          <Image src={AVATAR_SRC} alt="Toad Agent" fill sizes="24px" className="object-cover" />
                        </div>
                        <div className="min-w-0 flex-1">
                          {text && (
                            <div className="mb-1 inline-block max-w-full rounded-2xl rounded-tl-md border border-[#e0b23a]/15 bg-[#001126]/90 px-4 py-2.5 text-zinc-100 backdrop-blur-sm">
                              <SafeMarkdown text={text} />
                            </div>
                          )}
                          {toolParts.map((p: any, i: number) => (
                            <ToolResult key={`${message.id}-${i}`} part={p} />
                          ))}
                        </div>
                      </div>
                    )
                  })}

                  {isLoading && messages.length > 0 && messages[messages.length - 1].role === "user" && (
                    <div className="flex gap-2">
                      <div className="relative mt-1 h-6 w-6 shrink-0 overflow-hidden rounded-full ring-1 ring-[#e0b23a]/40">
                        <Image src={AVATAR_SRC} alt="Toad Agent" fill sizes="24px" className="object-cover" />
                      </div>
                      <div className="rounded-2xl rounded-tl-md border border-[#e0b23a]/15 bg-[#001126]/90 px-4 py-3 backdrop-blur-sm">
                        <div className="flex gap-1.5">
                          <span className="h-2 w-2 animate-bounce rounded-full bg-[#e0b23a]" style={{ animationDelay: "0ms" }} />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-[#e0b23a]" style={{ animationDelay: "150ms" }} />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-[#e0b23a]" style={{ animationDelay: "300ms" }} />
                        </div>
                      </div>
                    </div>
                  )}

                  {error && !isLoading && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-950/30 px-3 py-2 backdrop-blur-sm">
                      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <div className="flex-1 text-[11px] leading-relaxed text-amber-200/90">
                        {/rate_limited|rate limit|429|too many/i.test(error.message)
                          ? "The toad has spoken much this hour and needs a breath. Return a little later. "
                          : /sign_in_required|401|unauthorized/i.test(error.message)
                            ? "The toad only speaks with known travellers. Sign the message in your wallet to begin. "
                            : /not verified for this Farcaster|No verified wallet/i.test(error.message)
                              ? "This wallet isn't linked to your signed-in account. Switch to your verified wallet, then ask again. "
                              : /Wallet address required|Invalid wallet address/i.test(error.message)
                                ? "The toad can't see a connected wallet. Reconnect your wallet, then ask again. "
                                : /model_unavailable/i.test(error.message)
                                  ? "The toad cannot reach its oracle right now. This is on our side, not your wallet. Try again later. "
                                  : "The mist swallowed that reply. "}
                        <button
                          type="button"
                          onClick={() => regenerate({ body: { walletAddress: userAddress } })}
                          className="font-semibold text-amber-300 underline-offset-2 hover:underline"
                        >
                          Ask the toad again
                        </button>
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>
              </div>

              {/* Quick asks + input */}
              <div className="border-t border-[#e0b23a]/15 bg-[#000d1a]">
                {messages.length > 0 && (
                  <div className="scrollbar-none flex gap-1.5 overflow-x-auto px-3 pt-2.5">
                    {QUICK_ASKS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => ask(prompt)}
                        disabled={isLoading}
                        className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-[#e0b23a]/20 bg-[#001126] px-3 py-2 text-[11px] text-zinc-400 transition-colors hover:border-[#e0b23a]/50 hover:text-[#e0b23a] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                )}
                <form onSubmit={handleSubmit} className="p-3">
                  <div className="flex gap-2">
                    <input
                      ref={inputRef}
                      type="text"
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault()
                      }}
                      placeholder="Ask the toad oracle..."
                      disabled={isLoading}
                      className="flex-1 rounded-xl border border-[#e0b23a]/20 bg-[#001126] px-4 py-2.5 text-base text-white placeholder-zinc-500 transition-all focus:border-[#e0b23a]/50 focus:outline-none focus:ring-1 focus:ring-[#e0b23a]/25 disabled:opacity-50"
                    />
                    {isLoading ? (
                      <Button
                        type="button"
                        onClick={() => stop()}
                        aria-label="Stop the toad"
                        className="rounded-xl bg-[#001F3F] px-4 text-zinc-100 transition-all hover:bg-[#0b2d57]"
                      >
                        <Square className="h-4 w-4 fill-current" />
                      </Button>
                    ) : (
                      <Button
                        type="submit"
                        disabled={!input.trim()}
                        aria-label="Send"
                        className="rounded-xl bg-[#e0b23a] px-4 text-[#001F3F] shadow-[0_0_16px_rgba(224,178,58,0.3)] transition-all hover:bg-[#f0c75a] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Send className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  <p className="mt-2 flex items-center justify-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
                    <Scroll className="h-3 w-3" />
                    Not financial advice. Always DYOR.
                  </p>
                </form>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  )
}

/** Crystal-toad backdrop behind the chat area, darkened so messages stay legible. */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <Image
        src={BACKDROP_SRC}
        alt=""
        fill
        sizes="(max-width: 768px) 100vw, 760px"
        className="object-cover object-center opacity-50"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/85 via-zinc-950/70 to-zinc-950/95" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(224,178,58,0.10),transparent_65%)]" />
    </div>
  )
}
