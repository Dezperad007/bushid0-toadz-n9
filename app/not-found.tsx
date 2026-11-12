import Link from "next/link"

export const metadata = { title: "Lost in the swamp · BushidØ Toadz" }

export default function NotFound() {
  return (
    <main className="agent-clearance flex min-h-screen flex-col items-center justify-center gap-6 bg-[radial-gradient(ellipse_at_top,#0a2a52_0%,#001F3F_55%,#000d1a_100%)] px-6 py-12 text-center text-white">
      <p className="text-[11px] uppercase tracking-[0.35em] text-[#e0b23a]/80">404 · lost in the swamp</p>
      <h1 className="font-serif text-3xl font-bold tracking-wide text-[#e0b23a] sm:text-4xl">This path leads nowhere</h1>
      <div className="h-px w-24 bg-gradient-to-r from-transparent via-[#e0b23a]/70 to-transparent" aria-hidden="true" />
      <p className="max-w-sm text-sm leading-relaxed text-blue-100">
        The page you followed isn&apos;t here. Return to the pond and carry on.
      </p>
      <Link
        href="/"
        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-gradient-to-b from-[#f3cf6a] to-[#b98a1d] px-6 py-2.5 text-sm font-semibold text-[#001F3F] shadow-lg transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#e0b23a]/60"
      >
        Back to the pond
      </Link>
    </main>
  )
}
