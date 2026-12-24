"use client"

import { Suspense, useMemo, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { SafeAreaWrapper } from "@/components/safe-area-wrapper"
import { TobyWorldWordmark } from "@/components/tobyworld-wordmark"
import { FanNote } from "@/components/fan-note"
import { CornerOrnaments, VaultGallery, revealedCollections, useVaultHoldings, walletArtifactCounts } from "@/components/vault/vault-gallery"
import {
  WalletManager,
  buildWalletList,
  useSavedWallets,
  walletDisplayName,
} from "@/components/vault/wallet-manager"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { useQuickAuth } from "@/hooks/use-quick-auth"
import { useAppWallet } from "@/components/wallet/app-wallet-provider"
import { COLLECTION_DISPLAY_ORDER, TOBYWORLD_NFT_COLLECTIONS } from "@/lib/tobyworld-nfts"

function openExternal(url: string) {
  if (typeof window !== "undefined") window.open(url, "_blank", "noopener,noreferrer")
}

export default function VaultPage() {
  return (
    <Suspense
      fallback={
        <SafeAreaWrapper>
          <div className="flex min-h-screen items-center justify-center bg-[#001F3F]">
            <div className="animate-pulse font-serif text-lg tracking-wide text-white">Opening the vault...</div>
          </div>
        </SafeAreaWrapper>
      }
    >
      <VaultContent />
    </Suspense>
  )
}

function VaultContent() {
  const searchParams = useSearchParams()
  const { sdk, isFarcasterEnvironment } = useFarcasterSDK()
  const { user } = useQuickAuth(sdk)
  const wallet = useAppWallet()

  // Identity arrives via URL params from the home page (SDK context is lost on
  // full navigation), falling back to the live wallet or a Farcaster verification.
  const paramWallet = searchParams.get("wallet")
  const connectedAddress = paramWallet || wallet?.address || user?.verifications?.[0] || null

  const saved = useSavedWallets()
  const [peek, setPeek] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)

  const wallets = useMemo(
    () => buildWalletList(saved.data?.wallets ?? [], connectedAddress, peek),
    [saved.data, connectedAddress, peek],
  )
  const addresses = useMemo(() => wallets.map((w) => w.address), [wallets])
  const walletNames = useMemo(
    () => Object.fromEntries(wallets.map((w) => [w.address, walletDisplayName(w, w.address)])),
    [wallets],
  )
  // A focused wallet that was removed falls back to the combined view.
  const activeFocus = focus && addresses.includes(focus) ? focus : null

  const holdings = useVaultHoldings(addresses)
  const counts = useMemo(
    // Revealed artifacts only; "ALL" is de-duplicated across wallets.
    () => (holdings.data ? walletArtifactCounts(revealedCollections(holdings.data.collections)) : undefined),
    [holdings.data],
  )

  const backHref = (() => {
    const params = new URLSearchParams()
    if (user?.fid) params.set("fid", String(user.fid))
    if (connectedAddress) params.set("wallet", connectedAddress)
    const qs = params.toString()
    return qs ? `/?${qs}` : "/"
  })()

  return (
    <SafeAreaWrapper>
      <main className="agent-clearance relative isolate min-h-dvh overflow-x-hidden bg-[radial-gradient(ellipse_at_50%_-10%,#06224a_0%,#001126_40%,#000308_100%)] text-white">
        <div aria-hidden className="vault-stars pointer-events-none absolute inset-0 -z-10" />
        <div
          aria-hidden
          lang="ja"
          className="pointer-events-none absolute right-3 top-40 -z-10 select-none text-[11rem] leading-none text-[#e0b23a]/[0.035] [font-family:var(--font-kanji),serif] [writing-mode:vertical-rl]"
        >
          神聖深秘
        </div>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-16 pt-16 sm:px-6 lg:px-8">
          <header className="flex flex-col gap-4">
            <div className="flex items-center justify-between pr-24 sm:pr-36">
              <Link
                href={backHref}
                className="inline-flex min-h-11 items-center gap-1.5 rounded px-2 py-1 text-sm text-sky-100/60 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e0b23a]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Home
              </Link>
              <span className="text-[10px] uppercase tracking-[0.25em] text-[#e0b23a]">
                Base ·{" "}
                <span lang="ja" className="text-xs tracking-[0.15em] [font-family:var(--font-kanji),serif]">
                  金庫
                </span>
                <span className="sr-only"> (Vault)</span>
              </span>
            </div>

            <div className="relative isolate overflow-hidden rounded-sm border border-[#e0b23a]/45 bg-[#001F3F] shadow-[0_0_60px_-30px_rgba(224,178,58,0.6)]">
              <CornerOrnaments className="z-10" />
              <Image
                src="/images/tobyworld-floating-shrines.jpg"
                alt=""
                fill
                priority
                sizes="(max-width: 1152px) 100vw, 1152px"
                className="-z-20 object-cover object-center"
              />
              <div
                aria-hidden
                className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(0,13,26,0.92)_0%,rgba(0,31,63,0.7)_45%,rgba(0,31,63,0.25)_100%)]"
              />
              <div className="flex flex-col gap-3 px-5 py-6 sm:px-8 sm:py-8 lg:py-10">
                <h1 className="text-2xl sm:text-3xl lg:text-4xl [text-shadow:0_2px_12px_rgba(0,0,0,0.8)]">
                  <TobyWorldWordmark subtitle="Shinsei Fukashin" />
                </h1>
                <p className="max-w-xl text-sm leading-relaxed text-gray-200 text-pretty [text-shadow:0_1px_6px_rgba(0,0,0,0.9)] sm:text-base">
                  Land Deeds, Taboshi and Seeds, gathered from every wallet. Kept with their traits and rank.
                </p>
              </div>
            </div>
          </header>

          <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
            <aside className="lg:sticky lg:top-4 lg:w-80 lg:shrink-0">
              <WalletManager
                wallets={wallets}
                isLoading={saved.isLoading}
                loadError={Boolean(saved.error)}
                mutate={saved.mutate}
                focus={activeFocus}
                onFocusChange={setFocus}
                onPeek={setPeek}
                counts={counts}
              />
            </aside>

            <div className="min-w-0 flex-1">
              {addresses.length > 0 ? (
                <VaultGallery
                  addresses={addresses}
                  focus={activeFocus}
                  walletNames={walletNames}
                  onOpenExternal={openExternal}
                />
              ) : (
                <section className="grid gap-3 sm:grid-cols-2">
                  {COLLECTION_DISPLAY_ORDER.map((k) => TOBYWORLD_NFT_COLLECTIONS[k]).map((c) => (
                    <div key={c.key} className="rounded-sm border border-[#e0b23a]/20 bg-[#000d1a]/80 p-4 transition-colors hover:border-[#e0b23a]/50">
                      <div className="text-[10px] uppercase tracking-[0.2em] text-[#e0b23a]">{c.standard}</div>
                      <div className="mt-1 font-serif text-base tracking-wide">{c.shortName}</div>
                      <p className="mt-2 text-xs leading-relaxed text-gray-400 text-pretty">{c.tagline}</p>
                    </div>
                  ))}
                </section>
              )}
            </div>
          </div>
        </div>
        <FanNote />
      </main>
    </SafeAreaWrapper>
  )
}
