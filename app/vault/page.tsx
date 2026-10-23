"use client"

import { Suspense, useMemo, useState } from "react"
import Image from "next/image"
import { useSearchParams } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { SafeAreaWrapper } from "@/components/safe-area-wrapper"
import { TobyWorldWordmark } from "@/components/tobyworld-wordmark"
import { VaultGallery, useVaultHoldings } from "@/components/vault/vault-gallery"
import {
  WalletManager,
  buildWalletList,
  useSavedWallets,
  walletDisplayName,
} from "@/components/vault/wallet-manager"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { useQuickAuth } from "@/hooks/use-quick-auth"
import { useWallet } from "@/hooks/use-wallet"
import { COLLECTION_DISPLAY_ORDER, TOBYWORLD_NFT_COLLECTIONS } from "@/lib/tobyworld-nfts"

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[10px] uppercase tracking-[0.2em] text-[#B7A9FF]">{label}</dt>
      <dd className="font-serif text-2xl tracking-wide text-white [text-shadow:0_2px_8px_rgba(0,0,0,0.8)] lg:text-3xl">
        {value.toLocaleString()}
      </dd>
    </div>
  )
}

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
  const wallet = useWallet(sdk, isFarcasterEnvironment)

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
    () => (holdings.data ? Object.fromEntries(holdings.data.wallets.map((w) => [w.address, w.uniqueCount])) : undefined),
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
      <main className="min-h-screen bg-[#000d1a] text-white">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-16 pt-4 sm:px-6 lg:px-8">
          <header className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <a
                href={backHref}
                className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-sm text-gray-400 transition-colors hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Home
              </a>
              <span className="text-[10px] uppercase tracking-[0.25em] text-[#7B61FF]">
                Base ·{" "}
                <span lang="ja" className="text-xs tracking-[0.15em] [font-family:var(--font-kanji),serif]">
                  金庫
                </span>
                <span className="sr-only"> (Vault)</span>
              </span>
            </div>

            <div className="relative isolate overflow-hidden rounded-xl border border-[#7B61FF]/40 bg-[#001F3F]">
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
              <div className="flex flex-col gap-5 px-5 py-6 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between lg:py-10">
                <div className="flex max-w-xl flex-col gap-3">
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl [text-shadow:0_2px_12px_rgba(0,0,0,0.8)]">
                    <TobyWorldWordmark subtitle="Shinsei Fukashin" />
                  </h1>
                  <p className="text-sm leading-relaxed text-gray-200 text-pretty [text-shadow:0_1px_6px_rgba(0,0,0,0.9)] sm:text-base">
                    Your Land Deeds, TABOSHI, and Seeds across every wallet, catalogued with traits and rarity. Sealed
                    deeds wait on their own shelf until they reveal.
                  </p>
                </div>
                {holdings.data && (
                  <dl className="flex flex-wrap gap-x-8 gap-y-3 rounded-lg border border-[#7B61FF]/30 bg-[#000d1a]/75 px-5 py-3 backdrop-blur-sm lg:shrink-0">
                    <Stat label="Artifacts" value={holdings.data.totalUnique} />
                    <Stat label="Units" value={holdings.data.totalUnits} />
                    <Stat label="Wallets" value={addresses.length} />
                  </dl>
                )}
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
                    <div key={c.key} className="rounded-lg border border-[#7B61FF]/25 bg-[#001F3F] p-4">
                      <div className="text-[10px] uppercase tracking-[0.2em] text-[#7B61FF]">{c.standard}</div>
                      <div className="mt-1 font-serif text-base tracking-wide">{c.shortName}</div>
                      <p className="mt-2 text-xs leading-relaxed text-gray-400 text-pretty">{c.tagline}</p>
                    </div>
                  ))}
                </section>
              )}
            </div>
          </div>
        </div>
      </main>
    </SafeAreaWrapper>
  )
}
