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

/* ---------- Option A: Command Deck ---------- */

function OptionADesktop() {
  return (
    <>
      <Stub className="left-2 top-1.5">
        <Wordmark size={11} />
      </Stub>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>

      <Panel title="Markets" style={{ left: 8, top: 26, width: 118 }}>
        <StatRows compact />
      </Panel>
      <Panel title="Will" style={{ left: 8, top: 98, width: 118 }}>
        <Wallet size={6} />
      </Panel>
      <Panel style={{ left: 8, top: 150, width: 118 }}>
        <Profile size={6} />
      </Panel>

      <Panel style={{ right: 8, bottom: 8, left: 136, padding: 6 }}>
        <Buttons cols={7} size={6} />
      </Panel>
    </>
  )
}

function OptionAMobile() {
  return (
    <>
      <Stub className="left-2 top-1.5">
        <Wordmark size={7} />
      </Stub>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>
      <Panel title="Markets" style={{ left: 6, right: 6, top: 22 }}>
        <StatRows compact />
      </Panel>
      <Panel style={{ left: 6, right: 6, top: 74 }}>
        <Profile size={6} />
      </Panel>
      <Panel title="Will" style={{ left: 6, right: 6, top: 104 }}>
        <Wallet size={6} />
      </Panel>
      <Panel style={{ left: 6, right: 6, bottom: 6, padding: 5 }}>
        <Buttons cols={2} size={6} />
      </Panel>
    </>
  )
}

/* ---------- Option B: Shrine Columns ---------- */

function OptionBDesktop() {
  return (
    <>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>

      <Panel title="Markets" style={{ left: 8, top: 8, width: 104 }}>
        <StatRows compact />
      </Panel>
      <Panel style={{ left: 8, bottom: 8, width: 104 }}>
        <Profile size={6} />
      </Panel>

      <div className="absolute left-1/2 top-1/2 flex w-[120px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2">
        <Wordmark size={13} className="text-center" />
        <Panel className="relative" style={{ width: 110 }}>
          <Wallet size={6} />
        </Panel>
      </div>

      <Panel title="Pathways" style={{ right: 8, top: 22, bottom: 8, width: 92 }}>
        <Buttons cols={1} size={6} />
      </Panel>
    </>
  )
}

function OptionBMobile() {
  return (
    <>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>
      <div className="absolute left-0 right-0 top-5 flex flex-col items-center gap-1.5 px-2">
        <Wordmark size={8} className="text-center" />
        <Panel className="relative" style={{ width: "100%" }}>
          <Wallet size={6} />
        </Panel>
      </div>
      <Panel title="Markets" style={{ left: 6, right: 6, top: 76 }}>
        <StatRows compact />
      </Panel>
      <Panel style={{ left: 6, right: 6, top: 126 }}>
        <Profile size={6} />
      </Panel>
      <Panel title="Pathways" style={{ left: 6, right: 6, bottom: 6, padding: 5 }}>
        <Buttons cols={2} size={6} />
      </Panel>
    </>
  )
}

/* ---------- Option C: Floating Islands ---------- */

function OptionCDesktop() {
  return (
    <>
      <Stub className="left-2 top-1.5">
        <Wordmark size={11} />
      </Stub>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>

      <Panel title="Markets" style={{ left: 10, top: 30, width: 112 }}>
        <StatRows compact />
      </Panel>

      <Panel style={{ left: 72, top: 110, width: 104, rotate: "-1deg" }}>
        <Profile size={6} />
      </Panel>

      <Panel title="Will" style={{ right: 96, top: 24, width: 96 }}>
        <Wallet size={6} />
      </Panel>

      <Panel title="Pathways" style={{ right: 10, top: 40, width: 78 }}>
        <Buttons cols={1} size={5.5} />
      </Panel>

      <Stub className="bottom-2 left-1/2 -translate-x-1/2 text-[#3b82f6]">Ready to track toads</Stub>
    </>
  )
}

function OptionCMobile() {
  return (
    <>
      <Stub className="left-2 top-1.5">
        <Wordmark size={7} />
      </Stub>
      <Stub className="right-2 top-1.5 rounded-sm border border-gray-500 px-1 py-0.5">Connect</Stub>
      <Panel title="Markets" style={{ left: 6, width: 86, top: 22 }}>
        <StatRows compact />
      </Panel>
      <Panel title="Will" style={{ right: 6, width: 60, top: 30 }}>
        <Wallet size={5.5} />
      </Panel>
      <Panel style={{ left: 14, right: 14, top: 86 }}>
        <Profile size={6} />
      </Panel>
      <Panel title="Pathways" style={{ left: 6, right: 6, bottom: 6, padding: 5 }}>
        <Buttons cols={2} size={6} />
      </Panel>
    </>
  )
}

/* ---------- Gallery ---------- */

const OPTIONS = [
  {
    id: "A",
    name: "Command Deck",
    tagline: "Left rail of cards, action bar pinned along the bottom.",
    pros: [
      "Art stays mostly uncovered in the centre and right; the island reads clearly.",
      "Action buttons become a horizontal dock, which feels like a native desktop app.",
      "Mobile collapses to a clean top-to-bottom stack with the dock as a 2-column grid.",
    ],
    cons: ["Seven buttons in one row get tight; dropdown buttons ($tudy, Merch) need care."],
    Desktop: OptionADesktop,
    Mobile: OptionAMobile,
  },
  {
    id: "B",
    name: "Shrine Columns",
    tagline: "Centre altar for the wordmark and wallet, utility columns on each side.",
    pros: [
      "Wordmark + Connect become the hero, exactly where the eye lands.",
      "Pathways stay a vertical column like today, so nothing has to be re-learned.",
      "Symmetry suits the shrine art; left and right columns frame the island.",
    ],
    cons: ["Covers more art than A or C; centre column must stay narrow to work."],
    Desktop: OptionBDesktop,
    Mobile: OptionBMobile,
  },
  {
    id: "C",
    name: "Floating Islands",
    tagline: "Modules drift around the art at different sizes and offsets, like lily pads.",
    pros: [
      "Most atmospheric; feels like a world, not a dashboard.",
      "Each module can be sized to its content (stats wide, wallet small).",
      "Mobile keeps a hint of the drift with two staggered cards up top.",
    ],
    cons: [
      "Hardest to keep tidy as content grows (long names, extra buttons).",
      "Needs a consistent anchoring rule so it doesn't look random on wide screens.",
    ],
    Desktop: OptionCDesktop,
    Mobile: OptionCMobile,
  },
]

export function LayoutOptionsGallery() {
  return (
    <main className="min-h-screen bg-[#000d1a] px-4 py-10 text-white sm:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-10">
        <header className="flex flex-col gap-2">
          <span className="text-[10px] uppercase tracking-[0.25em] text-[#7B61FF]">Design review · home page</span>
          <h1 className="font-serif text-3xl tracking-wide">Three ways to split the card into modules</h1>
          <p className="max-w-2xl text-sm leading-relaxed text-gray-400 text-pretty">
            Same content in every option: wordmark, Connect, Markets, Test Your Will, profile/points, and the seven
            Pathway buttons. Only placement changes. Each is shown at a 16:9 desktop and a phone, drawn over the real
            background art. Pick one (or mix pieces) and I&apos;ll build it for real.
          </p>
        </header>

        {OPTIONS.map(({ id, name, tagline, pros, cons, Desktop, Mobile }) => (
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
                  <p className="text-sm text-gray-400">{tagline}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-6">
                <Frame width={420} height={236} label="Desktop">
                  <Desktop />
                </Frame>
                <Frame width={120} height={236} label="Mobile">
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
