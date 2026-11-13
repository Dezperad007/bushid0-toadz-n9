import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { LORE_RIDDLES, findRiddle, riddleImageUrl } from "@/lib/toby-lore"

const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

type Params = Promise<{ id: string }>

export function generateStaticParams() {
  return LORE_RIDDLES.map((r) => ({ id: r.id }))
}

/** Cast / X embed: the riddle's own artwork (or the app OG card) + a Mini App launch button. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const riddle = findRiddle((await params).id)
  if (!riddle) return {}
  const imageUrl = riddleImageUrl(riddle, BASE_URL)
  const title = `${riddle.emoji} ${riddle.title} · a riddle from the sacred pond`
  const description = `${riddle.riddle} 🐸 only those who study the lore will understand.`
  const launch = {
    version: "1",
    imageUrl,
    button: {
      title: "⛩️ solve it beneath the torii",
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
    openGraph: { title, description, images: [{ url: imageUrl, width: 1200, height: 800 }] },
    twitter: { card: "summary_large_image", title, description, images: [imageUrl], site: "@Bushid0toadz7" },
    other: {
      "fc:miniapp": JSON.stringify(launch),
      "fc:frame": JSON.stringify({ ...launch, button: { ...launch.button, action: { ...launch.button.action, type: "launch_frame" } } }),
    },
  }
}

export default async function ShareRiddlePage({ params }: { params: Params }) {
  const riddle = findRiddle((await params).id)
  if (!riddle) notFound()

  return (
    <main className="agent-clearance flex min-h-screen flex-col items-center justify-center gap-6 bg-[#001126] px-6 py-12">
      <header className="text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-[#e0b23a]">a riddle from the sacred pond</p>
        <h1 className="mt-2 text-balance text-2xl font-bold text-white">
          {riddle.emoji} {riddle.title}
        </h1>
      </header>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={riddleImageUrl(riddle)}
        alt={`Artwork for the riddle "${riddle.title}"`}
        className="aspect-[3/2] w-full max-w-md rounded-2xl border border-[#e0b23a]/40 object-cover"
      />
      <p className="max-w-md text-pretty text-center italic leading-relaxed text-sky-50">{riddle.riddle}</p>
      <Link href="/" className="metal-gold rounded-xl px-6 py-3 text-sm font-bold">
        ⛩️ answer beneath the torii
      </Link>
    </main>
  )
}
