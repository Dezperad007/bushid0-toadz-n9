import type { Metadata } from "next"
import Link from "next/link"
import { TokenClaimReveal } from "@/components/token-claim-reveal"
import {
  CLAIM_SHARE_BASE_URL,
  claimShareDescription,
  claimShareImageAlt,
  claimShareImageUrl,
  claimShareTitle,
  claimShareUrl,
  parseClaimShare,
} from "@/lib/claim-share"

type SearchParams = Promise<{ symbol?: string; amount?: string; usd?: string }>

const BASE_URL = CLAIM_SHARE_BASE_URL

function parse(params: { symbol?: string; amount?: string; usd?: string }) {
  return parseClaimShare(params)
}

/** Cast / X embed metadata: claim card + Mini App launch button. */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const sp = await searchParams
  const parsed = parse(sp)
  const imageUrl = claimShareImageUrl(parsed, BASE_URL)
  const title = claimShareTitle(parsed)
  const description = claimShareDescription(parsed)
  const pageUrl = parsed.hasClaim ? claimShareUrl(parsed, BASE_URL) : `${BASE_URL}/share/claim`
  const alt = claimShareImageAlt(parsed)
  const launch = {
    version: "1",
    imageUrl,
    button: {
      title: "Claim your elements",
      action: {
        type: "launch_miniapp",
        name: "BushidØ Toadz",
        url: BASE_URL,
        splashImageUrl: `${BASE_URL}/api/app-icon?v=3`,
        splashBackgroundColor: "#001F3F",
      },
    },
  }

  return {
    title,
    description,
    alternates: { canonical: pageUrl },
    openGraph: {
      title,
      description,
      url: pageUrl,
      images: [{ url: imageUrl, width: 1200, height: 800, alt }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [{ url: imageUrl, alt }],
      site: "@Bushid0toadz7",
      creator: "@Bushid0toadz7",
    },
    other: {
      "fc:miniapp": JSON.stringify(launch),
      "fc:frame": JSON.stringify({
        ...launch,
        button: { ...launch.button, action: { ...launch.button.action, type: "launch_frame" } },
      }),
      "fc:frame:image": imageUrl,
      "fc:frame:button:1": "Claim your elements",
      "fc:frame:button:1:action": "launch_frame",
      "fc:frame:button:1:target": JSON.stringify({
        type: "launch_frame",
        name: "BushidØ Toadz",
        url: BASE_URL,
        splashImageUrl: `${BASE_URL}/api/app-icon?v=3`,
        splashBackgroundColor: "#001F3F",
      }),
    },
  }
}

export default async function ShareClaimPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams
  const { visual, amount, usd, hasClaim } = parse(sp)
  const imageUrl = hasClaim
    ? `/share/claim/og?symbol=${encodeURIComponent(visual.symbol)}&amount=${amount.toFixed(3)}&usd=${usd.toFixed(3)}`
    : "/bushido-toadz-og.jpg"

  return (
    <main className="agent-clearance flex min-h-screen flex-col items-center justify-center gap-8 bg-[#001F3F] px-6 py-12">
      <header className="text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-[#e0b23a]">Elemental Claim</p>
        <h1 className="mt-2 text-balance text-2xl font-bold text-white">{hasClaim ? "The runes have spoken" : "The runes await"}</h1>
      </header>

      {hasClaim ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt={claimShareImageAlt({ symbol: visual.symbol, amount, usd })}
          className="aspect-[3/2] w-full max-w-xl rounded-2xl border border-[#e0b23a]/40 object-cover"
        />
      ) : null}

      <section
        className="w-full max-w-sm rounded-2xl border-2 p-6"
        style={{ borderColor: visual.accent, background: "rgba(255,255,255,0.03)" }}
        aria-label={`${visual.displayName} claim reveal`}
      >
        {hasClaim ? (
          <TokenClaimReveal symbol={visual.symbol} amount={amount} usdValue={usd} />
        ) : (
          <p className="text-center text-sm text-blue-100/80">
            Earn points with your toads, then cast the elemental runes to claim TOBY, TABOSHI or PATIENCE.
          </p>
        )}
      </section>

      <Link href="/" className="metal-gold rounded-xl px-6 py-3 text-sm font-bold">
        Claim your own elements
      </Link>
    </main>
  )
}
