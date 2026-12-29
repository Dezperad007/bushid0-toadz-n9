import type { Metadata } from "next"
import Link from "next/link"
import { clampCycleNumber, cycleDisplayName } from "@/lib/tournament-cycles"
import {
  CYCLE_SHARE_BASE_URL,
  cycleReminderArtVariant,
  cycleShareImageSize,
  cycleShareDescription,
  cycleShareImageAlt,
  cycleShareImagePath,
  cycleShareImageUrl,
  cycleShareTitle,
  cycleShareUrl,
  parseCycleShareEvent,
} from "@/lib/cycle-share"
import { CycleShareButton } from "@/components/cycle-share-button"

type Params = Promise<{ cycleNumber: string }>
type SearchParams = Promise<{ event?: string; share?: string; art?: string; variant?: string }>

const BASE_URL = CYCLE_SHARE_BASE_URL

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}): Promise<Metadata> {
  const cycleNumber = clampCycleNumber((await params).cycleNumber)
  const query = await searchParams
  const event = parseCycleShareEvent(query.event)
  const art = event === "reminder" ? cycleReminderArtVariant(cycleNumber, { variant: query.art ?? query.variant }) : undefined
  const title = cycleShareTitle(cycleNumber, event)
  const description = cycleShareDescription(cycleNumber, event)
  const pageUrl = cycleShareUrl(cycleNumber, event, BASE_URL, art)
  const imageUrl = cycleShareImageUrl(cycleNumber, event, BASE_URL, art)
  const alt = cycleShareImageAlt(cycleNumber, event, art)
  const imageSize = cycleShareImageSize(cycleNumber, event)
  const launch = {
    version: "1",
    imageUrl,
    button: {
      title: "Open Cycle board",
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
      images: [{ url: imageUrl, width: imageSize.width, height: imageSize.height, alt }],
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
    },
  }
}

export default async function ShareCyclePage({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}) {
  const cycleNumber = clampCycleNumber((await params).cycleNumber)
  const query = await searchParams
  const event = parseCycleShareEvent(query.event)
  const art = event === "reminder" ? cycleReminderArtVariant(cycleNumber, { variant: query.art ?? query.variant }) : undefined
  const title = cycleShareTitle(cycleNumber, event)
  const description = cycleShareDescription(cycleNumber, event)
  const imageUrl = cycleShareImagePath(cycleNumber, event, art)
  const alt = cycleShareImageAlt(cycleNumber, event, art)
  const imageSize = cycleShareImageSize(cycleNumber, event)

  return (
    <main className="agent-clearance flex min-h-dvh flex-col items-center justify-center gap-6 overflow-x-hidden bg-[#001F3F] px-4 pb-16 pt-20 text-white">
      <header className="max-w-xl text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-[#e0b23a]">{cycleDisplayName(cycleNumber)} · of 7</p>
        <h1 className="mt-2 text-balance text-2xl font-bold sm:text-3xl">{title}</h1>
        <p className="mt-3 text-pretty text-sm leading-relaxed text-sky-100/75">{description}</p>
      </header>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl}
        alt={alt}
        className="w-full max-w-xl rounded-2xl border border-[#e0b23a]/40 object-cover"
        style={{ aspectRatio: `${imageSize.width} / ${imageSize.height}` }}
      />

      <div className="flex w-full max-w-sm flex-col gap-3">
        <CycleShareButton cycleNumber={cycleNumber} event={event} art={art} className="w-full" />
        <Link
          href="/leaderboard?tab=cycle"
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#e0b23a]/50 px-4 text-sm font-semibold text-[#fff1b8]"
        >
          View {cycleDisplayName(cycleNumber)} leaderboard
        </Link>
      </div>

      <nav aria-label="Cycle share card previews" className="flex w-full max-w-xl flex-wrap justify-center gap-2">
        {(
          [
            ["start", "Start"],
            ["countdown", "Countdown"],
            ["countdown1", "1 day"],
            ["gate", "Gate opens"],
            ["reminder", "Reminder"],
            ["end", "End"],
          ] as const
        ).map(([key, label]) => (
          <Link
            key={key}
            href={key === "reminder" ? `/share/cycle/${cycleNumber}?event=reminder&art=1` : `/share/cycle/${cycleNumber}?event=${key}`}
            className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold ${
              event === key
                ? "border-[#e0b23a] bg-[#e0b23a] text-[#001F3F]"
                : "border-[#e0b23a]/40 text-[#fff1b8]"
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>
    </main>
  )
}
