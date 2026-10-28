import type { ReactNode } from "react"

// The `!` modifiers beat shadcn Button's `[&_svg]:size-4` so the glyphs scale with the text.
const GLYPH = "!inline-block !h-[0.74em] !w-[0.74em] shrink-0"

/** The Toby coin glyph used in place of every "O": a filled disc with a horizontal slot. */
function CoinO() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={GLYPH} fill="currentColor">
      <path
        fillRule="evenodd"
        d="M50 0a50 50 0 1 1 0 100A50 50 0 0 1 50 0Zm-30 41a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h60a3 3 0 0 0 3-3V44a3 3 0 0 0-3-3H20Z"
      />
    </svg>
  )
}

/** Flanking mark from the banner: a disc with a notch opening toward the text. */
function NotchedDisc({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      className={`${GLYPH} ${flip ? "-scale-x-100" : ""}`}
      fill="currentColor"
    >
      <path
        fillRule="evenodd"
        d="M50 0a50 50 0 1 1 0 100A50 50 0 0 1 50 0Zm-30 41a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h70a50 50 0 0 0 0-18H20Z"
      />
    </svg>
  )
}

/** Renders one word in the banner style, swapping each "O" for the coin glyph. */
function CoinWord({ text }: { text: string }) {
  const parts: ReactNode[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    parts.push(ch === "O" ? <CoinO key={i} /> : <span key={i}>{ch}</span>)
  }
  return <span className="inline-flex items-center gap-[0.06em]">{parts}</span>
}

interface Props {
  /** Optional line shown under the wordmark, e.g. "Shinsei Fukashin". */
  subtitle?: string
  className?: string
}

export function TobyWorldWordmark({ subtitle, className = "" }: Props) {
  return (
    <span className={`inline-flex flex-col items-center leading-none ${className}`}>
      <span className="sr-only">TobyWorld {subtitle}</span>
      <span
        aria-hidden="true"
        className="inline-flex items-center gap-[0.32em] font-sans text-[1.1em] font-black uppercase leading-none"
      >
        <NotchedDisc />
        <CoinWord text="TOBY" />
        <CoinWord text="WORLD" />
        <NotchedDisc flip />
      </span>
      {subtitle ? (
        <span
          aria-hidden="true"
          className="mt-[0.4em] whitespace-nowrap font-serif text-[0.6em] uppercase tracking-[0.22em] opacity-90"
        >
          {subtitle}
        </span>
      ) : null}
    </span>
  )
}
