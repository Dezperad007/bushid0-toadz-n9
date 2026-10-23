import type { CSSProperties, ReactNode } from "react"

/* Shared mock building blocks. These are drawn to scale inside a device frame. */

const BG = "/images/bg-leaf.png"

function Frame({
  width,
  height,
  children,
  label,
}: {
  width: number
  height: number
  children: ReactNode
  label: string
}) {
  return (
    <figure className="flex flex-col items-center gap-2">
      <div
        className="relative overflow-hidden rounded-lg border border-[#7B61FF]/40 bg-[#000d1a] shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)]"
        style={{ width, height }}
      >
        <img src={BG} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" />
        <div className="absolute inset-0 bg-[#000d1a]/35" />
        <div className="absolute inset-0">{children}</div>
      </div>
      <figcaption className="text-[11px] uppercase tracking-[0.2em] text-gray-500">{label}</figcaption>
    </figure>
  )
}

function Panel({
  children,
  className = "",
  style,
  title,
}: {
  children?: ReactNode
  className?: string
  style?: CSSProperties
  title?: string
}) {
  return (
    <div
      className={`absolute flex flex-col gap-1.5 rounded-md border border-[#7B61FF]/60 bg-[#001F3F]/70 p-2 backdrop-blur-sm ${className}`}
      style={style}
    >
      {title && <div className="font-serif text-[9px] uppercase tracking-[0.18em] text-[#B7A9FF]">{title}</div>}
      {children}
    </div>
  )
}

function Wordmark({ size = 14, className = "" }: { size?: number; className?: string }) {
  return (
    <div
      className={`max-w-[70%] font-serif font-bold tracking-wide ${className}`}
      style={{ fontSize: size, lineHeight: 1.1 }}
      aria-label="Bushido Toad Tracker"
    >
      <span className="text-[#7B61FF]">Bushido</span> <span className="text-[#f59e0b]">Toad</span>{" "}
      <span className="text-[#22c55e]">Tracker</span>
    </div>
  )
}

function StatRows({ compact = false }: { compact?: boolean }) {
  const rows = [
    ["TOBY", "$3.40M", "text-[#3b82f6]"],
    ["TABOSHI", "$1.18M", "text-[#22c55e]"],
    ["PATIENCE", "$32.4M", "text-[#ef4444]"],
  ]
  return (
    <div className={`flex flex-col ${compact ? "gap-0.5" : "gap-1"}`}>
      {rows.map(([n, v, c]) => (
        <div key={n} className={`flex items-center justify-between font-serif ${compact ? "text-[7px]" : "text-[8px]"}`}>
          <span className={c}>
            {n}: <span className="opacity-80">{v}</span>
          </span>
          <span className="text-[#ef4444]">▼ 5%</span>
        </div>
      ))}
    </div>
  )
}

const BUTTONS: Array<[string, string]> = [
  ["Reveal", "#7B61FF"],
  ["Spread Lore", "#f97316"],
  ["SuperToby", "#2563eb"],
  ["Bushid0 Toadz", "#d97706"],
  ["Toby World", "#1e3a5f"],
  ["$tudy", "#dc2626"],
  ["Merch", "#16a34a"],
]

function Buttons({ cols = 1, size = 7 }: { cols?: 1 | 2 | 4 | 7; size?: number }) {
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
      {BUTTONS.map(([label, color]) => (
        <div
          key={label}
          className="truncate rounded-sm px-1 py-0.5 text-center font-serif text-white"
          style={{ background: color, fontSize: size }}
        >
          {label}
        </div>
      ))}
    </div>
  )
}

function Wallet({ size = 7 }: { size?: number }) {
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <div className="font-serif text-white" style={{ fontSize: size + 1 }}>
        Test Your Will
      </div>
      <div className="rounded-sm bg-[#7B61FF] px-2 py-0.5 text-white" style={{ fontSize: size }}>
        Connect wallet
      </div>
    </div>
  )
}

function Profile({ size = 7 }: { size?: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className="h-5 w-5 shrink-0 rounded-full border border-[#7B61FF] bg-[#00152b]" />
      <div className="flex flex-col" style={{ fontSize: size }}>
        <span className="font-serif text-white">Welcome, Toad</span>
        <span className="text-[#22c55e]">Points: 1,240 · Streak 4d</span>
      </div>
    </div>
  )
}

function Stub({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`absolute text-[7px] text-gray-300 ${className}`}>{children}</div>
}

function Divider() {
  return <div className="my-0.5 h-px w-full bg-[#7B61FF]/30" />
}

/* Frames are drawn at 1.4x the first round so details read clearly. Desktop 588x330, phone 168x330. */

/* ---------- Option 1: Two Pillars ----------
   Left pillar = everything about YOU and the market. Right pillar = the seven Pathways. */

function Opt1Desktop() {
  return (
    <>
      <Stub className="left-3 top-2.5">
        <Wordmark size={15} />
      </Stub>
      <Stub className="right-3 top-2.5 rounded-sm border border-gray-500 px-1.5 py-0.5 text-[8px]">Connect</Stub>

      <Panel title="Pond" style={{ left: 14, top: 44, width: 232, bottom: 18 }} className="gap-2 p-3">
        <StatRows />
        <Divider />
        <Wallet size={8} />
        <Divider />
        <Profile size={8} />
      </Panel>

      <Panel title="Pathways" style={{ right: 14, top: 44, width: 160 }} className="p-3">
        <Buttons cols={1} size={9} />
      </Panel>
    </>
  )
}

function Opt1Mobile() {
  return (
    <>
      <Stub className="left-2 top-1.5">
        <Wordmark size={9} />
      </Stub>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>
      <Panel title="Pond" style={{ left: 8, right: 8, top: 30 }} className="gap-1.5">
        <StatRows compact />
        <Divider />
        <Wallet size={7} />
        <Divider />
        <Profile size={6} />
      </Panel>
      <Panel title="Pathways" style={{ left: 8, right: 8, top: 176 }}>
        <Buttons cols={2} size={7} />
      </Panel>
    </>
  )
}

/* ---------- Option 2: Hero + Dock ----------
   One centred hero module (wordmark, markets, wallet). One slim dock of Pathways pinned to the bottom. */

function Opt2Desktop() {
  return (
    <>
      <Stub className="right-3 top-2.5 rounded-sm border border-gray-500 px-1.5 py-0.5 text-[8px]">Connect</Stub>

      <Panel style={{ left: 134, right: 134, top: 34 }} className="items-center gap-2.5 p-4 text-center">
        <Wordmark size={18} className="max-w-none text-center" />
        <div className="w-full px-6">
          <StatRows />
        </div>
        <Divider />
        <div className="flex w-full items-center justify-between gap-4 px-6">
          <Profile size={8} />
          <Wallet size={8} />
        </div>
      </Panel>

      <Panel style={{ left: 60, right: 60, bottom: 14 }} className="p-2">
        <Buttons cols={7} size={8} />
      </Panel>
    </>
  )
}

function Opt2Mobile() {
  return (
    <>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>
      <Panel style={{ left: 8, right: 8, top: 24 }} className="items-center gap-1.5 text-center">
        <Wordmark size={10} className="max-w-none text-center" />
        <div className="w-full">
          <StatRows compact />
        </div>
        <Divider />
        <Wallet size={7} />
        <Profile size={6} />
      </Panel>
      <Panel style={{ left: 8, right: 8, bottom: 8 }}>
        <Buttons cols={2} size={7} />
      </Panel>
    </>
  )
}

/* ---------- Option 3: Ticker + Two Panels ----------
   A thin market ticker spans the top. Below, Will/Profile left and Pathways right, with art breathing between. */

function Opt3Desktop() {
  return (
    <>
      <Stub className="left-3 top-2.5">
        <Wordmark size={15} />
      </Stub>
      <Stub className="right-3 top-2.5 rounded-sm border border-gray-500 px-1.5 py-0.5 text-[8px]">Connect</Stub>

      <Panel style={{ left: 14, right: 14, top: 44 }} className="flex-row items-center justify-around p-2">
        {[
          ["TOBY", "$3.40M", "text-[#3b82f6]"],
          ["TABOSHI", "$1.18M", "text-[#22c55e]"],
          ["PATIENCE", "$32.4M", "text-[#ef4444]"],
        ].map(([n, v, c]) => (
          <div key={n} className={`flex items-center gap-1.5 font-serif text-[9px] ${c}`}>
            <span>{n}</span>
            <span className="opacity-80">{v}</span>
            <span className="text-[#ef4444]">▼ 5%</span>
          </div>
        ))}
      </Panel>

      <Panel title="Your Will" style={{ left: 14, bottom: 18, width: 220 }} className="gap-2 p-3">
        <Wallet size={8} />
        <Divider />
        <Profile size={8} />
      </Panel>

      <Panel title="Pathways" style={{ right: 14, bottom: 18, width: 300 }} className="p-3">
        <Buttons cols={2} size={8} />
      </Panel>
    </>
  )
}

function Opt3Mobile() {
  return (
    <>
      <Stub className="left-2 top-1.5">
        <Wordmark size={9} />
      </Stub>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>
      <Panel style={{ left: 8, right: 8, top: 30 }} className="gap-0.5 p-1.5">
        <StatRows compact />
      </Panel>
      <Panel title="Your Will" style={{ left: 8, right: 8, top: 84 }} className="gap-1.5">
        <Wallet size={7} />
        <Divider />
        <Profile size={6} />
      </Panel>
      <Panel title="Pathways" style={{ left: 8, right: 8, bottom: 8 }}>
        <Buttons cols={2} size={7} />
      </Panel>
    </>
  )
}

/* ---------- Option 4: Side Console ----------
   Everything lives in ONE tall console hugging the left edge; the right two-thirds is pure art. */

function Opt4Desktop() {
  return (
    <>
      <Stub className="right-3 top-2.5 rounded-sm border border-gray-500 px-1.5 py-0.5 text-[8px]">Connect</Stub>

      <Panel style={{ left: 14, top: 14, bottom: 14, width: 236 }} className="gap-2.5 p-3">
        <Wordmark size={14} className="max-w-none" />
        <Divider />
        <StatRows />
        <Divider />
        <div className="flex items-center justify-between gap-2">
          <Profile size={7} />
          <div className="rounded-sm bg-[#7B61FF] px-1.5 py-0.5 text-[7px] text-white">Connect</div>
        </div>
        <Divider />
        <div className="font-serif text-[8px] uppercase tracking-[0.18em] text-[#B7A9FF]">Pathways</div>
        <Buttons cols={2} size={7} />
      </Panel>

      <Stub className="bottom-3 right-3 text-[8px] italic text-gray-400">art breathes here</Stub>
    </>
  )
}

function Opt4Mobile() {
  return (
    <>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>
      <Panel style={{ left: 8, right: 8, top: 24, bottom: 8 }} className="gap-1.5">
        <Wordmark size={10} className="max-w-none" />
        <Divider />
        <StatRows compact />
        <Divider />
        <Wallet size={7} />
        <Profile size={6} />
        <Divider />
        <Buttons cols={2} size={7} />
      </Panel>
    </>
  )
}

const OPTIONS = [
  {
    id: "1",
    name: "Two Pillars",
    modules: 2,
    tagline: "You on the left, the world on the right. Art shows between and around them.",
    pros: [
      "Simplest mental model: one card is about you and the pond, the other is where to go.",
      "Pathways keep their familiar vertical stack.",
      "Mobile is two cards stacked, nothing hidden.",
    ],
    cons: ["The left pillar is tall and dense; needs clear dividers inside."],
    Desktop: Opt1Desktop,
    Mobile: Opt1Mobile,
  },
  {
    id: "2",
    name: "Hero + Dock",
    modules: 2,
    tagline: "A single centred hero card; Pathways become a slim dock along the bottom edge.",
    pros: [
      "Most symmetrical and the most art visible on desktop.",
      "The wordmark becomes a true hero instead of a label.",
      "Dock is a familiar pattern from game launchers and OS taskbars.",
    ],
    cons: ["Seven dock buttons get narrow on laptops; may need icons + labels.", "Hero card can feel floaty."],
    Desktop: Opt2Desktop,
    Mobile: Opt2Mobile,
  },
  {
    id: "3",
    name: "Ticker + Two Panels",
    modules: 3,
    tagline: "A thin market ticker spans the top; Will/Profile and Pathways anchor the bottom corners.",
    pros: [
      "Markets read like a ticker tape, which is what they are.",
      "The middle band of the art is fully clear; the composition frames the shrine.",
      "Pathways in a 2-column grid are compact without crowding.",
    ],
    cons: ["Three modules on mobile means more scrolling than Option 1 or 2."],
    Desktop: Opt3Desktop,
    Mobile: Opt3Mobile,
  },
  {
    id: "4",
    name: "Side Console",
    modules: 1,
    tagline: "Everything in one tall console on the left; the right two-thirds is uninterrupted art.",
    pros: [
      "Maximum art. The page becomes a scene with a HUD, not a dashboard.",
      "One module means one visual language, one scroll area, nothing to align.",
      "Mobile is literally the same console, full width.",
    ],
    cons: ["Closest to the current single card, just moved aside; less of a change."],
    Desktop: Opt4Desktop,
    Mobile: Opt4Mobile,
  },
]

export function LayoutOptionsGallery() {
  return (
    <main className="min-h-screen bg-[#000d1a] px-4 py-10 text-white sm:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-10">
        <header className="flex flex-col gap-2">
          <span className="text-[10px] uppercase tracking-[0.25em] text-[#7B61FF]">Design review · home page</span>
          <h1 className="font-serif text-3xl tracking-wide">Round 2: fewer, larger modules</h1>
          <p className="max-w-2xl text-sm leading-relaxed text-gray-400 text-pretty">
            Same content every time: wordmark, Connect, Markets, Test Your Will, profile/points, and the seven Pathway
            buttons. Each option uses one to three modules, drawn to scale over the real background art at desktop and
            phone. Pick one (or mix pieces) and I&apos;ll build it for real.
          </p>
        </header>

        {OPTIONS.map(({ id, name, modules, tagline, pros, cons, Desktop, Mobile }) => (
          <section
            key={id}
            aria-labelledby={`opt-${id}`}
            className="grid gap-6 rounded-xl border border-[#7B61FF]/30 bg-[#001F3F]/40 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]"
          >
            <div className="flex flex-col gap-5">
              <div className="flex items-baseline gap-3">
                <span className="font-serif text-4xl text-[#7B61FF]">{id}</span>
                <div>
                  <h2 id={`opt-${id}`} className="font-serif text-xl tracking-wide">
                    {name}
                  </h2>
                  <p className="text-sm text-gray-400">
                    <span className="text-[#B7A9FF]">
                      {modules} module{modules === 1 ? "" : "s"}
                    </span>{" "}
                    · {tagline}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-6">
                <Frame width={588} height={330} label="Desktop">
                  <Desktop />
                </Frame>
                <Frame width={168} height={330} label="Mobile">
                  <Mobile />
                </Frame>
              </div>
            </div>
            <dl className="flex flex-col gap-4 text-sm">
              <div>
                <dt className="mb-1.5 text-[10px] uppercase tracking-[0.2em] text-[#22c55e]">Why it works</dt>
                {pros.map((p) => (
                  <dd key={p} className="leading-relaxed text-gray-300 text-pretty">
                    · {p}
                  </dd>
                ))}
              </div>
              <div>
                <dt className="mb-1.5 text-[10px] uppercase tracking-[0.2em] text-[#f59e0b]">Watch out for</dt>
                {cons.map((c) => (
                  <dd key={c} className="leading-relaxed text-gray-300 text-pretty">
                    · {c}
                  </dd>
                ))}
              </div>
            </dl>
          </section>
        ))}
      </div>
    </main>
  )
}
