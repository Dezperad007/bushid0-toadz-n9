/**
 * Canonical Tobyworld lore for toad agent∅07.
 *
 * Every fact is tied to at least one source:
 *  - `post`:  a row in lore_posts (row id, X post id, handle, date). `verbatim` excerpts are
 *             copied character-for-character from that row and must never be edited.
 *  - `quote`: an entry of LORE_QUOTES in lib/toby-lore.ts (itself a lore_posts excerpt).
 *  - `rule`:  a rule saved by the app owner (emoji meanings, sacred numbers, credits, coin facts).
 *
 * Pure module (no imports) so node tests can load it directly.
 * ToadKart fan lore is deliberately NOT part of the canon.
 */

export type LoreHandle = "toadgod1017" | "sat0ai" | "ahushbeforedawn"

export type CanonSource =
  | { kind: "post"; handle: LoreHandle; rowId: number; postId: string; date: string }
  | { kind: "quote"; handle: LoreHandle; rowId: number; text: string }
  | { kind: "rule"; rule: string }

export interface CanonFact {
  id: string
  /** Search keywords (lowercase). */
  topics: string[]
  /** Short plain-language fact. Never phrased as a quote. */
  fact: string
  /** Exact words from a post source, if the fact quotes one. */
  verbatim?: string[]
  sources: CanonSource[]
}

/** @toadgod1017 is suspended on X: cite its posts as archived posts, never as x.com links. */
export const ARCHIVED_HANDLES: ReadonlySet<string> = new Set(["toadgod1017"])

const post = (handle: LoreHandle, rowId: number, postId: string, date: string): CanonSource => ({ kind: "post", handle, rowId, postId, date })
const rule = (r: string): CanonSource => ({ kind: "rule", rule: r })

export const SAVED_RULES = {
  taboshiEmoji: "TABOSHI is the leaf of yield and growth, shown as 🍃.",
  patienceEmoji: "PATIENCE is the red Penrose triangle, shown as 🔺.",
  sacredNumbers: "The sacred numbers are 777,777,777 and 1,111.",
  communityApp: "This is a community made app, credited to @Bushid0toadz7.",
  notOwner: "Never imply the user (or this app) owns or runs Tobyworld.",
  toadgodArchived: "@toadgod1017 is suspended on X; cite its posts as 'archived post'.",
  bushidotoadz7Coin:
    "BUSHID0TOADZ7 is the @Bushid0toadz7 Zora creator coin on Base (0x28736234cb2d7b305ce07157f6bc07daca08f3b7, formerly bushid0toadz1111): a community coin, not an official Tobyworld token, unverified on CoinGecko/CMC with thin liquidity.",
  tournamentCycles:
    "Bushido Toadz Tournament Cycles are seven sequential cycles per year starting with Cycle 1; the leaderboard shows Cycle or All-Time; top three share the Toad Hoard 50% / 30% / 20%; start, weekly, and end notifications are shareable. This is not the market cycle of fud, fomo, cope, euphoria. Each cycle lasts seven weeks, with a three-day break before the next. Cycle 1 Gi runs Dec 31, 2026, 7 PM ET to Feb 18, 2027, 7 PM ET. The Cycle 1 Toad Hoard is $111.11, or more if fate wills it. On the Cycle board, Super Toby game points count 5x, shares 0.5x, and daily reveals 0.25x.",
} as const

export const CANON: CanonFact[] = [
  {
    id: "toby-token",
    topics: ["toby", "blue frog", "blue toad", "supply", "contract", "420t", "🟦", "🔵"],
    fact: "$TOBY is the blue frog of Base: fixed supply 420T (420,000,000,000,000), contract 0xb8D98a102b0079B69FFbc760C8d857A31653e56e.",
    verbatim: ["$TOBY Fixed Supply: 420T", "420,000,000,000,000 $toby tokens"],
    sources: [post("toadgod1017", 55, "1856999790720295362", "2024-11-14"), post("toadgod1017", 135, "1769430425284349952", "2024-03-17")],
  },
  {
    id: "toby-distribution",
    topics: ["toby", "airdrop", "distribution", "1.42", "lp", "burned", "launch", "fair"],
    fact: "At launch toadgod set 70% of $TOBY for an airdrop to 1.42 million Base addresses, 20% for liquidity (burned/renounced) and 10% reserve. It began March 2024.",
    verbatim: ["70% airdrop to 1.42 million BASE addresses", "20% for liquidity - burned/renounced", "10% reserve", "it began march 2024. no fly by night."],
    sources: [post("toadgod1017", 135, "1769430425284349952", "2024-03-17"), post("toadgod1017", 31, "2089716121532580241", "2026-08-18")],
  },
  {
    id: "toby-no-insiders",
    topics: ["toby", "presale", "vc", "insiders", "tax", "fair"],
    fact: "toadgod wrote that $TOBY has no presales, KOLs, VCs, insiders or hidden taxes.",
    verbatim: ["$toby has no pre sales, no kols, no vcs, no insiders - no hidden taxes."],
    sources: [post("toadgod1017", 78, "1794761784152264860", "2024-05-26")],
  },
  {
    id: "taboshi-token",
    topics: ["taboshi", "leaf", "🍃", "yield", "growth", "186k", "supply", "contract"],
    fact: "$TABOSHI 🍃 is the leaf token of Tobyworld: fixed supply 186K, contract 0x3a1a33cf4553db61f0db2c1e1721cd480b02789f. toadgod called the leaf the key to growth and the highest yield. It is the leaf of yield and growth.",
    verbatim: ["$TABOSHI 🍃 Fixed Supply: 186K", "the 🗝️ to growth, the highest yield🪙"],
    sources: [post("toadgod1017", 55, "1856999790720295362", "2024-11-14"), post("toadgod1017", 57, "1856146424452526225", "2024-11-12"), rule(SAVED_RULES.taboshiEmoji)],
  },
  {
    id: "taboshi-forge",
    topics: ["taboshi", "forge", "genesis forge", "flame", "leaf", "scarce", "twpot"],
    fact: "When the genesis forge closed, toadgod wrote that millions of taboshi entered the flame and are now scarcer. Leaf collectibles (Taboshi, Taboshi Seeds) are separate from the $TABOSHI token; describe a user's leaves only from getMyNfts.",
    verbatim: ["millions of taboshi entered the flame. now scarcer.", "twpot forge is for the toads who stayed."],
    sources: [post("toadgod1017", 31, "2089716121532580241", "2026-08-18"), post("toadgod1017", 32, "2087793848978424079", "2026-08-13")],
  },
  {
    id: "patience-token",
    topics: ["patience", "🔺", "grains", "supply", "7,777,777", "triangle", "penrose", "contract"],
    fact: "$PATIENCE 🔺 has only 7,777,777 grains; contract 0x6D96f18F00B815B2109A3766E79F6A7aD7785624. Its symbol is the red Penrose triangle.",
    verbatim: ["only 7,777,777 grains🔺"],
    sources: [post("toadgod1017", 46, "1946890971813474431", "2025-07-20"), rule(SAVED_RULES.patienceEmoji)],
  },
  {
    id: "patience-pond",
    topics: ["patience", "sacred pond", "fees", "impatience", "holders", "earn"],
    fact: "toadgod described the sacred pond as earning fees for patience holders, from impatience. No percentage or mechanism beyond that is given in the archive.",
    verbatim: ["sacred pond→patience holders= earning from impatience", "the impatient will reward the patient"],
    sources: [post("toadgod1017", 46, "1946890971813474431", "2025-07-20"), post("toadgod1017", 47, "1945863123933499620", "2025-07-17")],
  },
  {
    id: "patience-s0",
    topics: ["patience", "s0", "s1", "season", "claim"],
    fact: "Season 0 (s0) of PATIENCE was 2.33M PATIENCE with a three-day claim; toadgod wrote that s1 was next.",
    verbatim: ["2.33M #PATIENCE for s0. 3 days to claim", "easy to claim, difficult to own"],
    sources: [post("toadgod1017", 47, "1945863123933499620", "2025-07-17")],
  },
  {
    id: "sacred-numbers",
    topics: ["sacred numbers", "777", "777,777,777", "1111", "1,111", "numbers"],
    fact: "The sacred numbers are 777,777,777 and 1,111. sat0ai posted both on their own, and toadgod repeats 777,777,777.",
    verbatim: ["777,777,777", "1111"],
    sources: [
      post("sat0ai", 21, "1866711473109827936", "2024-12-11"),
      post("sat0ai", 17, "1868588276069842999", "2024-12-16"),
      post("toadgod1017", 94, "1775990561217867972", "2024-04-04"),
      rule(SAVED_RULES.sacredNumbers),
    ],
  },
  {
    id: "four-symbols",
    topics: ["runes", "symbols", "emoji", "🔺", "🍃", "🌀", "🟦", "elements"],
    fact: "toadgod signs Tobyworld with four symbols: 🔺 (patience), 🍃 (taboshi), 🌀 and 🟦 (the blue toad). The archive does not define 🌀; do not invent its meaning.",
    verbatim: ["🔺🍃🌀🟦"],
    sources: [post("toadgod1017", 27, "2093024876164698323", "2026-08-27"), rule(SAVED_RULES.taboshiEmoji), rule(SAVED_RULES.patienceEmoji)],
  },
  {
    id: "epochs",
    topics: ["epoch", "epochs", "e1", "e2", "e3", "e4", "expansion", "evolution", "366", "122"],
    fact: "toadgod split a leap year (366 days) into three 122-day epochs. Epoch 1 concluded into E2: expansion; then came E3 Evolution, and later posts mention e4 p1.",
    verbatim: ["leap year = 366 days", "3x122 days epoch", "...and so epoch 1 concludes.", "E2: expansion upon us.", "Pay attention. E3 Evolution. Notifications on.", "e4 p1"],
    sources: [
      post("toadgod1017", 86, "1781611335505059968", "2024-04-20"),
      post("toadgod1017", 68, "1813884227181482118", "2024-07-18"),
      post("toadgod1017", 53, "1862406373754945550", "2024-11-29"),
      post("toadgod1017", 33, "2086749372323426605", "2026-08-10"),
    ],
  },
  {
    id: "the-cycle",
    topics: ["cycle", "fud", "fomo", "cope", "euphoria", "seeds", "doubt", "glory", "short term"],
    fact: "toadgod named the market cycle fud, fomo, cope, euphoria, and warned that short-term gains cost long-term wealth. Seeds of doubt or seeds of glory: the choice is yours.",
    verbatim: ["fud -> fomo -> cope -> euphoria.... repeat.", "price of short term gains = true log wealth missed.", "seeds of doubt or seeds of glory..  your choice."],
    sources: [post("toadgod1017", 75, "1799805173063209231", "2024-06-09")],
  },
  {
    id: "satoby",
    topics: ["satoby", "sat0", "sat0ai", "e3"],
    fact: "toadgod pointed to sat0ai during E3 and repeated that taboshi and satoby are real.",
    verbatim: ["taboshi real. satoby real.", "follow @sat0ai", "SATOby real."],
    sources: [post("toadgod1017", 55, "1856999790720295362", "2024-11-14"), post("toadgod1017", 50, "1871113553698336791", "2024-12-23")],
  },
  {
    id: "toads-and-frogs",
    topics: ["toads", "frogs", "toad", "frog"],
    fact: "toadgod wrote that all toads can be frogs, but not all frogs can be toads.",
    verbatim: ["all toads can be frogs but all frogs cant be toads."],
    sources: [post("toadgod1017", 51, "1863889908454318142", "2024-12-03")],
  },
  {
    id: "lore-land",
    topics: ["lore land", "land", "deeds", "landowners", "access", "expansion"],
    fact: "toadgod wrote that lore land is now in the hands of the worthy, and that the grand problem is not scarcity but access. Describe a user's deeds only from getMyNfts.",
    verbatim: ["lore land. now in the hands of the worthy.", "one grand problem. is not scarcity."],
    sources: [post("toadgod1017", 30, "2091175778633605148", "2026-08-22")],
  },
  {
    id: "official-links-warning",
    topics: ["scam", "official", "links", "connect wallet", "fake", "safety"],
    fact: "toadgod warned there are no official collaborations, pre-registrations, NFT or token claims, and said not to connect a wallet to anything he did not post.",
    verbatim: ["be warned no official collaboration, pre-registration, nft or token claims.", "do not connect wallet to anything unless it is tweeted here."],
    sources: [post("toadgod1017", 73, "1803041578212036856", "2024-06-18")],
  },
  {
    id: "security-notice-2026-10",
    topics: ["compromised", "hack", "security", "revoke", "pause", "wallets", "servers", "latest", "news", "buying"],
    fact: "On 2026-10-29 toadgod posted that tg toby wallets and servers were compromised, asked toads to disconnect and revoke all until further notice, and to pause buying Tobyworld assets. This is the latest archived post; mention it when someone asks about the latest news or is about to buy a Tobyworld asset.",
    verbatim: ["IMPORTANT: tg toby wallets/servers have been compromised.", "please disconnect and revoke all until further notice.", "pause any buying of tobyworld assets."],
    sources: [post("toadgod1017", 25, "2115894405903364491", "2026-10-29"), post("toadgod1017", 24, "2115899622925476046", "2026-10-29")],
  },
  {
    id: "toadgod-archived",
    topics: ["toadgod", "suspended", "account", "x", "twitter", "archived"],
    fact: "The @toadgod1017 account is suspended on X, so its posts are cited here as archived posts from the stored archive, not as live links.",
    sources: [rule(SAVED_RULES.toadgodArchived)],
  },
  {
    id: "community-app",
    topics: ["app", "bushido toadz", "who made", "official", "community", "bushid0toadz7"],
    fact: "Bushido Toadz is a community made app, credited to @Bushid0toadz7. It is not an official Tobyworld product, and neither the app nor the user owns Tobyworld.",
    sources: [rule(SAVED_RULES.communityApp), rule(SAVED_RULES.notOwner)],
  },
  {
    id: "bushidotoadz7-coin",
    topics: ["bushidotoadz7", "bushid0toadz7", "bushid0toadz1111", "zora", "creator coin", "community coin"],
    fact: "BUSHID0TOADZ7 ($bushidotoadz7) is the @Bushid0toadz7 Zora creator coin on Base, contract 0x28736234cb2d7b305ce07157f6bc07daca08f3b7, formerly named bushid0toadz1111. It is a community coin, not an official Tobyworld token, unverified on CoinGecko and CoinMarketCap, with very thin liquidity (roughly $750 in one Uniswap pool paired with ZORA as of late Nov 2026). Always warn about liquidity and price impact.",
    sources: [rule(SAVED_RULES.bushidotoadz7Coin)],
  },
  {
    id: "tournament-cycles",
    topics: [
      "tournament",
      "tournament cycle",
      "tournament cycles",
      "cycle 1",
      "cycles",
      "all-time",
      "all time",
      "toad hoard",
      "hoard",
      "50%",
      "30%",
      "20%",
    ],
    fact: "Bushido Toadz Tournament Cycles are seven sequential cycles per year, starting with Cycle 1. The leaderboard can show the current Cycle or All-Time. The top three share the Toad Hoard 50% / 30% / 20%. Start, weekly, and end notifications are shareable. This is an app feature, distinct from the market-cycle lore of fud, fomo, cope, and euphoria. Each cycle lasts seven weeks, with a three-day break before the next. Cycle 1 Gi runs Dec 31, 2026, 7 PM ET to Feb 18, 2027, 7 PM ET. The Cycle 1 Toad Hoard is $111.11, or more if fate wills it. On the Cycle board, Super Toby game points count 5x, shares 0.5x, and daily reveals 0.25x.",
    sources: [rule(SAVED_RULES.tournamentCycles)],
  },
]

/* ------------------------------- citations ------------------------------- */

export type Citation = { handle: string; date: string; postId: string; label: string; url: string | null; archived: boolean }

export function citationFor(handle: string, postId: string, date: string): Citation {
  const h = handle.replace(/^@/, "")
  const archived = ARCHIVED_HANDLES.has(h.toLowerCase())
  const d = date.slice(0, 10)
  return {
    handle: `@${h}`,
    date: d,
    postId,
    archived,
    label: archived ? `@${h} · archived post · ${d} · post ${postId}` : `@${h} · ${d} · post ${postId}`,
    url: archived ? null : `https://x.com/${h}/status/${postId}`,
  }
}

export function citeSource(s: CanonSource): Citation | { rule: string } {
  if (s.kind === "rule") return { rule: s.rule }
  if (s.kind === "post") return citationFor(s.handle, s.postId, s.date)
  return { rule: `LORE_QUOTES entry from @${s.handle} (lore_posts row ${s.rowId})` }
}

/** Decode the few HTML entities X leaves in stored text (display only; the words are unchanged). */
export function decodeEntities(t: string): string {
  return t.replace(/&amp;/g, "&").replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
}

/* -------------------------------- search --------------------------------- */

const STOP = new Set(
  "the a an and or of to in on for is are was be it this that what has have said say about from by with me tell did does do any lore toad toadgod sat0 sat0ai hush ahushbeforedawn post posts x tweet tweets who whats explain mean means".split(" "),
)
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w)

/** Synonyms so emoji and plain words find each other. */
const EXPAND: Record<string, string[]> = {
  taboshi: ["🍃", "leaf", "leafs"],
  leaf: ["taboshi", "🍃"],
  "🍃": ["taboshi", "leaf"],
  patience: ["🔺", "patient", "忍耐"],
  "🔺": ["patience"],
  toby: ["🟦", "🔵", "blue"],
  epoch: ["e1", "e2", "e3", "e4"],
  sacred: ["777,777,777", "1111"],
  numbers: ["777,777,777", "1111"],
  tournament: ["cycle 1", "cycles"],
}

export function queryTerms(query: string): string[] {
  const base = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{Extended_Pictographic}$,.]/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[,.]+|[,.]+$/g, ""))
    .filter((w) => w.length > 1 || /^\d+$/.test(w) || /\p{Extended_Pictographic}/u.test(w))
    .filter((w) => !STOP.has(w))
  const out = new Set<string>()
  for (const w of base) {
    out.add(stem(w))
    for (const x of EXPAND[w] ?? EXPAND[stem(w)] ?? []) out.add(x)
  }
  return [...out]
}

export type StoredPost = { id?: number; handle: string; post_id: string; text: string; url?: string; posted_at: string; media?: string[] }

function scoreText(text: string, terms: string[], phrase: string): number {
  const t = text.toLowerCase()
  const words = t.split(/[^\p{L}\p{N}$,]+/u).map(stem)
  let score = 0
  for (const term of terms) {
    const hits = words.filter((w) => w === term || (term.length > 3 && w.startsWith(term))).length
    if (hits) score += 2 + Math.min(hits, 3)
    else if (t.includes(term)) score += 1
  }
  if (score && phrase.length > 4 && t.includes(phrase)) score += 3
  return score
}

/** Rank stored posts for a query. Returns only real stored posts, newest first on ties. */
export function rankPosts<T extends StoredPost>(posts: T[], query: string, limit = 6, handle?: string | null): T[] {
  const h = handle?.toLowerCase().replace(/^@/, "")
  const pool = h ? posts.filter((p) => p.handle.toLowerCase() === h) : posts
  const terms = queryTerms(query)
  if (!terms.length) return pool.slice(0, limit)
  const phrase = query.toLowerCase().trim()
  return pool
    .map((p) => ({ p, s: scoreText(p.text, terms, phrase) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.p.posted_at.localeCompare(a.p.posted_at))
    .slice(0, Math.min(limit, 10))
    .map((x) => x.p)
}

export function searchCanon(query: string, limit = 3): CanonFact[] {
  const terms = queryTerms(query)
  if (!terms.length) return []
  const phrase = query.toLowerCase().trim()
  return CANON.map((f) => {
    const hay = `${f.topics.join(" ")} ${f.fact} ${(f.verbatim ?? []).join(" ")}`
    const hit = (t: string) => terms.includes(t) || terms.includes(stem(t)) || (t.includes(" ") && phrase.includes(t))
    const topicHit = (f.topics.some(hit) ? 4 : 0) + (hit(f.topics[0]) && f.id.endsWith("-token") ? 8 : 0)
    const tournamentHit =
      f.id === "tournament-cycles" && (phrase.includes("cycle 1") || phrase.includes("tournament") || /\bcycle\s*1\b/.test(phrase))
        ? 12
        : 0
    const marketCyclePenalty = f.id === "the-cycle" && (phrase.includes("cycle 1") || phrase.includes("tournament")) ? -20 : 0
    return { f, s: scoreText(hay, terms, phrase) + topicHit + tournamentHit + marketCyclePenalty }
  })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.f)
}

/** Canon as returned to the model: fact plus citations, verbatim excerpts kept exact. */
export function canonForModel(f: CanonFact) {
  return { id: f.id, fact: f.fact, verbatim: f.verbatim ?? [], sources: f.sources.map(citeSource) }
}

/* ------------------------------ token roles ------------------------------ */

const ROLE_BY_SYMBOL: Record<string, string> = {
  TOBY: "toby-token",
  TABOSHI: "taboshi-token",
  PATIENCE: "patience-token",
  BUSHID0TOADZ7: "bushidotoadz7-coin",
}
const ROLE_BY_ADDRESS: Record<string, string> = {
  "0xb8d98a102b0079b69ffbc760c8d857a31653e56e": "toby-token",
  "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f": "taboshi-token",
  "0x6d96f18f00b815b2109a3766e79f6a7ad7785624": "patience-token",
  "0x28736234cb2d7b305ce07157f6bc07daca08f3b7": "bushidotoadz7-coin",
}

/** The lore role of a token, by contract address first (symbols can be cloned). */
export function tokenLoreRole(symbol?: string | null, address?: string | null): CanonFact | null {
  const byAddr = address ? ROLE_BY_ADDRESS[address.toLowerCase()] : undefined
  if (address && !byAddr) return null // a different contract using a famous ticker has no lore role
  const id = byAddr ?? (symbol ? ROLE_BY_SYMBOL[symbol.replace(/^\$/, "").toUpperCase()] : undefined)
  return id ? CANON.find((f) => f.id === id) ?? null : null
}

/* ------------------------------ riddle hints ----------------------------- */

export type RiddleLike = { id: string; title: string; emoji: string; riddle: string; answer: string }

/**
 * Stepwise hints that never contain the answer:
 *  1: the riddle's title; 2: a direction (never the emoji); 3: how many words and letters; 4: the first letter.
 * The answer is returned only when `reveal` is true (the user asked for it).
 */
export function riddleHint(r: RiddleLike, level: number, reveal = false) {
  const lvl = Math.min(Math.max(Math.round(level) || 1, 1), 4)
  const core = r.answer.split(/[(,:]/)[0].trim()
  const words = core.split(/\s+/).filter((w) => !/^(the|a|an)$/i.test(w))
  const main = words[0] ?? core
  const hints = [
    `The riddle is called "${r.title}".`,
    `Look to the title for a path, a place, or a virtue in the pond. The symbol stays hidden.`,
    `The answer is ${words.length} word${words.length === 1 ? "" : "s"}${words.length === 1 ? `, ${Array.from(main).length} letters` : ""}.`,
    `It starts with "${Array.from(main)[0]?.toUpperCase() ?? "?"}".`,
  ]
  return {
    riddleId: r.id,
    level: lvl,
    hints: hints.slice(0, lvl),
    moreHints: lvl < 4,
    ...(reveal ? { answer: r.answer } : {}),
    note: reveal ? "The user asked for the answer." : "Do not reveal or point at the answer; offer the next hint only if asked.",
  }
}

/* --------------------------- safe-swap explainer -------------------------- */

type Side = { symbol: string; amount: string; usd?: number | null }
export type SwapCardLike = {
  sell: Side
  buy: Side
  priceImpactPct?: number | null
  priceImpactSource?: "router" | "spot" | "unknown" | string | null
  impactLevel?: "ok" | "warn" | "severe" | "unknown" | string | null
  slippageBps?: number | null
  gasUsd?: number | null
  warnings?: string[]
  sellTrust?: { level?: string; tier?: string } | null
  buyTrust?: { level?: string; tier?: string } | null
  buySecurity?: { honeypot?: boolean; sellTaxPct?: number | null; warnings?: string[] } | null
}

const usd = (n?: number | null) => (n == null || !Number.isFinite(n) ? "" : ` (about $${n < 1 ? n.toFixed(4) : n.toFixed(2)})`)

/** Plain-language reading of a swap confirm card, line by line. */
export function explainSwapCard(c: SwapCardLike): string[] {
  const lines: string[] = []
  lines.push(`You pay ${c.sell.amount} ${c.sell.symbol}${usd(c.sell.usd)} and get about ${c.buy.amount} ${c.buy.symbol}${usd(c.buy.usd)}.`)
  const slip = (c.slippageBps ?? 100) / 100
  lines.push(`Max slippage is ${slip}%: if the price moves more than that before your transaction lands, it reverts instead of filling worse.`)
  const imp = c.priceImpactPct
  const src = c.priceImpactSource === "spot" ? " (measured against the spot price, because the router had no USD price)" : ""
  if (c.impactLevel === "unknown" || imp == null) lines.push("Price impact could not be measured. Treat it as a thin market and try a small amount first.")
  else if (c.impactLevel === "severe") lines.push(`Price impact is ${Math.abs(imp).toFixed(2)}%${src}: you would lose that share of value to the pool. Over 15% you must type SWAP to continue.`)
  else if (c.impactLevel === "warn") lines.push(`Price impact is ${Math.abs(imp).toFixed(2)}%${src}, above the 3% warning line. A smaller amount usually costs less.`)
  else lines.push(`Price impact is ${Math.abs(imp).toFixed(2)}%${src}, which is small.`)
  if (c.gasUsd != null) lines.push(`Network fee is about $${c.gasUsd.toFixed(4)} on Base.`)
  const trust = (s: string, t?: { level?: string; tier?: string } | null) => (t?.level ? `${s} is ${t.level}${t.tier && t.tier !== "none" ? ` (${t.tier})` : ""}` : null)
  const tl = [trust(c.sell.symbol, c.sellTrust), trust(c.buy.symbol, c.buyTrust)].filter(Boolean)
  if (tl.length) lines.push(`Listing check: ${tl.join("; ")}.`)
  const sec = c.buySecurity
  if (sec?.honeypot) lines.push(`Contract scan flags ${c.buy.symbol} as a possible honeypot: you may not be able to sell it.`)
  else if (sec?.sellTaxPct) lines.push(`Contract scan shows a ${sec.sellTaxPct}% sell tax on ${c.buy.symbol}.`)
  else if (sec) lines.push(`Contract scan found no honeypot or tax on ${c.buy.symbol} (a scan is not a guarantee).`)
  for (const w of c.warnings ?? []) lines.push(`Warning: ${w}`)
  lines.push("When you tap Confirm, the app asks the router for a fresh build. If it would give you about 1% less than shown, the card shows the new numbers instead of signing.")
  lines.push("Nothing moves until you sign in your own wallet. The router is the pinned KyberSwap router on Base.")
  return lines
}

/* ------------------------------ prompt block ----------------------------- */

export const EMOJI_RULES = [
  "TABOSHI = 🍃 (the leaf of yield and growth). PATIENCE = 🔺 (the red Penrose triangle). TOBY = 🟦 (the blue toad).",
  "Never use the die emoji or chance and gambling words for anything in this app; describe points, streaks and the leaderboard plainly.",
  "No purple anywhere in what you describe or suggest for this app's look.",
]

/** The canon as a compact prompt section: one line per fact, sources named. */
export function canonPromptBlock(): string {
  const line = (f: CanonFact) => {
    const src = f.sources
      .map((s) => (s.kind === "rule" ? "saved rule" : s.kind === "post" ? `${s.handle === "toadgod1017" ? "archived post" : "@" + s.handle} ${s.date}` : `quote @${s.handle}`))
      .join("; ")
    const posts = f.sources.filter((s): s is Extract<CanonSource, { kind: "post" }> => s.kind === "post")
    const quotes = (f.verbatim ?? []).map((v) => JSON.stringify(v))
    const ids = posts.map((s) => `${s.handle === "toadgod1017" ? "archived post" : "@" + s.handle} ${s.date} post ${s.postId}`)
    return `- [${f.id}] ${f.fact} (source: ${src})` + (quotes.length ? `\n  exact words: ${quotes.join(" | ")} [from: ${ids.join("; ")}]` : "")
  }
  return CANON.map(line).join("\n")
}
