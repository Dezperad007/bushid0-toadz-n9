"use client"

import { Suspense, useState } from "react"
import { useSearchParams } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { SafeAreaWrapper } from "@/components/safe-area-wrapper"
import { VaultGallery } from "@/components/vault/vault-gallery"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { useQuickAuth } from "@/hooks/use-quick-auth"
import { useWallet } from "@/hooks/use-wallet"
import { TOBYWORLD_NFT_COLLECTIONS } from "@/lib/tobyworld-nfts"

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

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

  // Let anyone peek into another wallet's vault too.
  const [lookup, setLookup] = useState("")
  const [lookupAddress, setLookupAddress] = useState<string | null>(null)
  const activeAddress = lookupAddress || connectedAddress
  const isValidLookup = ADDRESS_RE.test(lookup.trim())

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
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pb-16 pt-4 sm:px-6">
          <header className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <a
                href={backHref}
                className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-sm text-gray-400 transition-colors hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Home
              </a>
              <span className="text-[10px] uppercase tracking-[0.25em] text-[#7B61FF]">Base · TobyWorld</span>
            </div>

            <div className="rounded-lg border border-[#7B61FF]/40 bg-[#001F3F] p-5">
              <h1 className="font-serif text-2xl tracking-wide text-balance sm:text-3xl">TobyWorld Vault</h1>
              <p className="mt-1 text-sm leading-relaxed text-gray-400 text-pretty">
                Every Lore chapter, Taboshi Seed, Taboshi1, and Land Deed this wallet holds, catalogued with its
                traits.
              </p>

              {activeAddress ? (
                <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-gray-500">Wallet</span>
                  <code className="rounded bg-[#000d1a] px-2 py-1 font-mono text-[11px] text-gray-200">
                    {activeAddress.slice(0, 6)}...{activeAddress.slice(-4)}
                  </code>
                  {lookupAddress && (
                    <button
                      type="button"
                      onClick={() => {
                        setLookupAddress(null)
                        setLookup("")
                      }}
                      className="text-[#7B61FF] underline-offset-2 hover:underline"
                    >
                      {connectedAddress ? "back to my wallet" : "clear"}
                    </button>
                  )}
                </div>
              ) : (
                <p className="mt-4 text-xs text-amber-300">
                  No wallet connected. Connect on the home page, or look up any address below.
                </p>
              )}

              <form
                className="mt-4 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (isValidLookup) setLookupAddress(lookup.trim())
                }}
              >
                <label htmlFor="vault-lookup" className="sr-only">
                  Look up a wallet address
                </label>
                <input
                  id="vault-lookup"
                  value={lookup}
                  onChange={(e) => setLookup(e.target.value)}
                  placeholder="Look up any 0x address"
                  spellCheck={false}
                  autoComplete="off"
                  className="min-w-0 flex-1 rounded border border-[#7B61FF]/30 bg-[#000d1a] px-3 py-2 font-mono text-xs text-white placeholder:text-gray-600 focus:border-[#7B61FF] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!isValidLookup}
                  className="rounded bg-[#7B61FF] px-4 py-2 text-sm text-white transition-colors hover:bg-[#1652F0] disabled:cursor-not-allowed disabled:bg-gray-700 disabled:text-gray-400"
                >
                  Open
                </button>
              </form>
            </div>
          </header>

          {activeAddress ? (
            <VaultGallery key={activeAddress.toLowerCase()} address={activeAddress} onOpenExternal={openExternal} />
          ) : (
            <section className="grid gap-3 sm:grid-cols-3">
              {Object.values(TOBYWORLD_NFT_COLLECTIONS).map((c) => (
                <div key={c.key} className="rounded-lg border border-[#7B61FF]/25 bg-[#001F3F] p-4">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-[#7B61FF]">{c.standard}</div>
                  <div className="mt-1 font-serif text-base tracking-wide">{c.shortName}</div>
                  <p className="mt-2 text-xs leading-relaxed text-gray-400 text-pretty">{c.tagline}</p>
                </div>
              ))}
            </section>
          )}
        </div>
      </main>
    </SafeAreaWrapper>
  )
}
