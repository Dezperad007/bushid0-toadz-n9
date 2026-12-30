import { headers } from "next/headers"
import { isPreviewPushHost } from "@/lib/web-push-shared"
import {
  cycleGenericShareCopy,
  cycleReminderArtVariant,
  cycleShareCopy,
  cycleShareImageAlt,
  cycleShareImagePath,
  defaultCycle1,
  latestReleasedCycleShareEvent,
  parseCycleShareEvent,
  resolvePublicCycleShareEvent,
  type CycleShareArtVariant,
  type CycleShareEvent,
  type TournamentCycle,
} from "@/lib/tournament-cycles"
import { loadTournamentCycles } from "@/lib/tournament-cycle-store"

export function cycleShareReviewOpen(host: string | null | undefined): boolean {
  const value = (host || "").split(",")[0]?.trim() || ""
  const hostname = value.replace(/:\d+$/, "").toLowerCase()
  if (hostname === "localhost" || hostname === "127.0.0.1") return true
  return isPreviewPushHost(hostname)
}

export async function loadShareCycle(cycleNumber: number): Promise<TournamentCycle> {
  const loaded = await loadTournamentCycles()
  return loaded.cycles.find((cycle) => cycle.cycleNumber === cycleNumber) || defaultCycle1()
}

export async function resolveCycleShareView(opts: {
  cycleNumber: number
  eventParam?: string | null
  artParam?: string | null
  host?: string | null
  now?: number
}): Promise<{
  cycle: TournamentCycle
  reviewOpen: boolean
  event: CycleShareEvent | null
  art?: CycleShareArtVariant
  title: string
  description: string
  imagePath: string
  imageAlt: string
}> {
  const now = opts.now ?? Date.now()
  const host = opts.host ?? (await headers()).get("host")
  const reviewOpen = cycleShareReviewOpen(host)
  const cycle = await loadShareCycle(opts.cycleNumber)
  const requested = opts.eventParam ? parseCycleShareEvent(opts.eventParam) : latestReleasedCycleShareEvent(cycle, now)
  const event = requested ? resolvePublicCycleShareEvent(requested, cycle, now, reviewOpen) : latestReleasedCycleShareEvent(cycle, now)
  if (!event) {
    const generic = cycleGenericShareCopy(opts.cycleNumber)
    return {
      cycle,
      reviewOpen,
      event: null,
      title: generic.title,
      description: generic.body,
      imagePath: "/images/cycle-share.jpg",
      imageAlt: `${generic.title} · BushidØ Toadz Tournament Cycles`,
    }
  }
  const art = event === "reminder" ? cycleReminderArtVariant(opts.cycleNumber, { variant: opts.artParam, startsAt: cycle.startsAt, now }) : undefined
  const copy = cycleShareCopy(opts.cycleNumber, event, cycle)
  return {
    cycle,
    reviewOpen,
    event,
    art,
    title: copy.title,
    description: copy.body,
    imagePath: cycleShareImagePath(opts.cycleNumber, event, art, now),
    imageAlt: cycleShareImageAlt(opts.cycleNumber, event, art, now),
  }
}
