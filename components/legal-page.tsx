import type { ReactNode } from "react"
import Link from "next/link"

/** Shared shell for the /privacy and /terms pages, styled like the rest of bushidø toadz7. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-dvh overflow-x-hidden bg-[radial-gradient(ellipse_at_50%_-10%,#06224a_0%,#001126_40%,#000308_100%)] px-4 pb-10 pt-16 text-white sm:px-6">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-4 flex items-center justify-between pr-24 text-xs text-[#e0b23a]/70 sm:pr-36">
          <Link href="/" className="inline-flex min-h-11 items-center font-serif tracking-wide hover:text-[#e0b23a]">
            ⛩️ bushidø toadz7
          </Link>
          <Link href="/" className="inline-flex min-h-11 items-center hover:text-[#e0b23a]">
            ‹ back to the app
          </Link>
        </div>
        <article className="rounded-2xl border border-[#e0b23a]/25 bg-[#001126]/85 p-5 text-[15px] leading-relaxed text-blue-50 shadow-[0_0_40px_rgba(0,0,0,.45)] backdrop-blur-sm sm:p-8 [&_a]:text-[#e0b23a] [&_a]:underline [&_a]:underline-offset-2 [&_h2]:mb-2 [&_h2]:mt-6 [&_h2]:font-serif [&_h2]:text-lg [&_h2]:text-[#e0b23a] [&_li]:my-1 [&_p]:mb-3 [&_strong]:text-white [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5">
          <h1 className="font-serif text-2xl text-[#e0b23a] sm:text-3xl">{title}</h1>
          <p className="mt-1 text-xs text-blue-200/60">Last updated: December 12, 2026</p>
          {children}
        </article>
        <p className="mt-6 text-center text-[11px] text-[#e0b23a]/60">
          <Link href="/privacy" className="hover:text-[#e0b23a]">privacy</Link>
          {" · "}
          <Link href="/terms" className="hover:text-[#e0b23a]">terms</Link>
          {" · "}
          <a href="https://x.com/Bushid0toadz7" target="_blank" rel="noopener noreferrer" className="hover:text-[#e0b23a]">
            @Bushid0toadz7
          </a>
        </p>
      </div>
    </main>
  )
}
