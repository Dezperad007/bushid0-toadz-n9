import type { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { clampCycleNumber, cycleDisplayName, cycleShareImageSize, cycleShareImageUrl, cycleShareUrl } from "@/lib/tournament-cycles"
import { CYCLE_SHARE_BASE_URL } from "@/lib/cycle-share"
import { resolveCycleShareView } from "@/lib/cycle-share-release"
import { CycleShareActions } from "@/components/cycle-share-actions"
import { loadCyclePayouts } from "@/lib/tournament-cycle-store"

type Params = Promise<{ cycleNumber: string }>
type SearchParams = Promise<{ event?: string; share?: string; art?: string; variant?: string }>

const BASE_URL = CYCLE_SHARE_BASE_URL

export const dynamic = "force-dynamic"
export const revalidate = 0

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}): Promise<Metadata> {
  const cycleNumber = clampCycleNumber((await params).cycleNumber)
  const query = await searchParams
  const host = (await headers()).get("host")
  const view = await resolveCycleShareView({
    cycleNumber,
    eventParam: query.event,
    artParam: query.art ?? query.variant,
    host,
  })
  const event = view.event || "start"
  const title = view.title
  const description = view.description
  const pageUrl = view.event ? cycleShareUrl(cycleNumber, view.event, BASE_URL, view.art) : `${BASE_URL}/share/cycle/${cycleNumber}`
  const imageUrl = view.event
    ? cycleShareImageUrl(cycleNumber, view.event, BASE_URL, view.art)
    : `${BASE_URL}${view.imagePath}`
  const alt = view.imageAlt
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
  const host = (await headers()).get("host")
  const view = await resolveCycleShareView({
    cycleNumber,
    eventParam: query.event,
    artParam: query.art ?? query.variant,
    host,
  })
  const imageSize = cycleShareImageSize(cycleNumber, view.event || "start")
  const winners = view.event === "end" ? await loadCyclePayouts(view.cycle) : []

  return (
    <main className="agent-clearance flex min-h-dvh flex-col items-center justify-center gap-6 overflow-x-hidden bg-[#001F3F] px-4 pb-16 pt-20 text-white">
      <header className="max-w-xl text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-[#e0b23a]">{cycleDisplayName(cycleNumber)} · of 7</p>
        <h1 className="mt-2 text-balance text-2xl font-bold sm:text-3xl">{view.title}</h1>
        <p className="mt-3 text-pretty text-sm leading-relaxed text-sky-100/75">{view.description}</p>
      </header>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={view.imagePath}
        alt={view.imageAlt}
        className="w-full max-w-xl rounded-2xl border border-[#e0b23a]/40 object-cover"
        style={{ aspectRatio: `${imageSize.width} / ${imageSize.height}` }}
      />

      {winners.length > 0 ? (
        <ol className="grid w-full max-w-xl grid-cols-3 gap-2" aria-label="Cycle winners">
          {winners.map((winner) => (
            <li key={winner.rank} className="rounded-xl border border-[#e0b23a]/40 px-2 py-2 text-center">
              <p className="text-[10px] uppercase tracking-wide text-sky-100/55">{winner.rank === 1 ? "1st" : winner.rank === 2 ? "2nd" : "3rd"}</p>
              <p className="truncate text-sm font-semibold text-white">{winner.displayName || (winner.fid ? `FID ${winner.fid}` : "Open")}</p>
              <p className="text-[11px] tabular-nums text-[#e0b23a]">{winner.payoutLabel}</p>
            </li>
          ))}
        </ol>
      ) : null}

      <div className="flex w-full max-w-sm flex-col gap-3">
        {view.event ? (
          <CycleShareActions
            cycleNumber={cycleNumber}
            event={view.event}
            art={view.art}
            cycle={view.cycle}
            title={view.title}
            body={view.description}
          />
        ) : null}
        <Link
          href="/leaderboard?tab=cycle"
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#e0b23a]/50 px-4 text-sm font-semibold text-[#fff1b8]"
        >
          View {cycleDisplayName(cycleNumber)} leaderboard
        </Link>
      </div>

      {view.reviewOpen ? (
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
                view.event === key
                  ? "border-[#e0b23a] bg-[#e0b23a] text-[#001F3F]"
                  : "border-[#e0b23a]/40 text-[#fff1b8]"
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>
      ) : null}
    </main>
  )
}
