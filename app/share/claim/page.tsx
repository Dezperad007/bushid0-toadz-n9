import type { Metadata } from "next"
import Link from "next/link"
import { TokenClaimReveal } from "@/components/token-claim-reveal"
import { getTokenVisual, formatTokenAmount, formatUsd } from "@/lib/token-visuals"

type SearchParams = Promise<{ symbol?: string; amount?: string; usd?: string }>

const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

function parse(params: { symbol?: string; amount?: string; usd?: string }) {
  const visual = getTokenVisual(params.symbol)
  return {
    visual,
    amount: Number.parseFloat(params.amount || "0") || 0,
    usd: Number.parseFloat(params.usd || "0") || 0,
  }
}

/** Cast embed metadata: static preview card + Mini App frame launch button. */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const sp = await searchParams
  const { visual, amount, usd } = parse(sp)
  // No claim details (bare /share/claim link): use a neutral card instead of "0.000 TOBY claimed".
  const hasClaim = amount > 0
  const imageUrl = hasClaim
    ? `${BASE_URL}/api/claim-image?symbol=${encodeURIComponent(visual.symbol)}&amount=${amount}&usd=${usd}`
    : `${BASE_URL}/bushido-toadz-og.jpg`
  const title = hasClaim
    ? `${formatTokenAmount(amount)} ${visual.displayName} claimed (${formatUsd(usd)})`
    : "Elemental claim · BushidØ Toadz"
  const description = hasClaim
    ? `${visual.tagline}. A community-made bushido toadz7 app on Base. Daily riddles, lore, a leaderboard, a game and a vault.`
    : "A community-made bushido toadz7 app on Base. Daily riddles, lore, a leaderboard, a game and a vault."

  return {
    title,
    description,
    openGraph: { title, description, images: [{ url: imageUrl, width: 1200, height: 800 }] },
    twitter: { card: "summary_large_image", title, description, images: [imageUrl] },
    other: {
      "fc:frame": JSON.stringify({
        version: "next",
        imageUrl,
        button: {
          title: "Claim your elements",
          action: { type: "launch_frame", name: "BushidØ Toadz", url: BASE_URL },
        },
      }),
    },
  }
}

export default async function ShareClaimPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams
  const { visual, amount, usd } = parse(sp)

  return (
    <main className="agent-clearance flex min-h-screen flex-col items-center justify-center gap-8 bg-[#001126] px-6 py-12">
      <header className="text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-gray-500">Elemental Claim</p>
        <h1 className="mt-2 text-balance text-2xl font-bold text-white">{amount > 0 ? "The runes have spoken" : "The runes await"}</h1>
      </header>

      <section
        className="w-full max-w-sm rounded-2xl border-2 p-6"
        style={{ borderColor: visual.accent, background: "rgba(255,255,255,0.03)" }}
        aria-label={`${visual.displayName} claim reveal`}
      >
        {amount > 0 ? (
          <TokenClaimReveal symbol={visual.symbol} amount={amount} usdValue={usd} />
        ) : (
          // Opened without claim details (e.g. a bare link): no "0.000 TOBY" card.
          <p className="text-center text-sm text-blue-100/80">
            Earn points with your toads, then cast the elemental runes to claim TOBY, TABOSHI or PATIENCE.
          </p>
        )}
      </section>

      <Link
        href="/"
        className="rounded-lg px-6 py-3 text-sm font-bold text-white transition-opacity hover:opacity-90"
        style={{ background: visual.accent }}
      >
        Claim your own elements
      </Link>
    </main>
  )
}
