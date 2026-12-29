"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/game", label: "Game" },
  { href: "/vault", label: "Vault" },
  { href: "/leaderboard", label: "Leaderboard" },
] as const

/** Compact Home / Game / Vault / Leaderboard pills for sub-pages. */
export function PageQuickNav() {
  const pathname = usePathname() || "/"
  return (
    <nav
      aria-label="App pages"
      className="flex w-full max-w-full flex-wrap items-center gap-1 min-[481px]:max-w-[calc(100vw-7.5rem)] min-[481px]:flex-nowrap"
    >
      {LINKS.map(({ href, label }) => {
        const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`)
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border px-2 text-[10px] font-medium backdrop-blur-md sm:px-3 sm:text-xs ${
              active
                ? "border-[#e0b23a] bg-[#e0b23a] text-[#001F3F]"
                : "border-[#e0b23a]/35 bg-[#001F3F]/80 text-[#ffe9a8] hover:border-[#e0b23a]/70 hover:text-white"
            }`}
          >
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
