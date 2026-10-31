/**
 * Tobyworld lore used by the daily notification job and the share-cast modal.
 *
 * Limits that shape this content:
 *  - Neynar (Farcaster) notifications: title <= 32 chars, body <= 128 chars
 *  - Base Dashboard notifications:      title <= 30 chars, body <= 200 chars
 * Every daily message below fits both, so one text goes to every channel.
 */

export interface DailyMessage {
  title: string
  body: string
  /** Set only for verbatim quotes: the lore_posts row the words come from. */
  source?: { handle: string; postId: number }
}

export interface LoreRiddle {
  /** Stable slug. Also the image filename: /public/riddles/<id>.png (or .jpg/.webp via `image`). */
  id: string
  title: string
  emoji: string
  riddle: string
  answer: string
  /** Optional explicit image path/URL. Defaults to RIDDLE_IMAGE_FILES lookup, then the app OG card. */
  image?: string
}

export const DAILY_MESSAGES: DailyMessage[] = [
  // Verbatim words from the lore_posts archive (handle + post id kept so they stay checkable).
  { title: "📜 toadgod spoke", body: "\"the stone does not bend in wind. it stills itself, and waits.\" — toadgod. be the stone today.", source: { handle: "toadgod1017", postId: 37 } },
  { title: "📜 toadgod spoke", body: "\"there is no light without darkness.\" — toadgod. the dawn is here. step into it.", source: { handle: "toadgod1017", postId: 70 } },
  { title: "📜 toadgod spoke", body: "\"hold silence in chaos; that is the strength beneath form.\" — toadgod. the pond is open.", source: { handle: "toadgod1017", postId: 37 } },
  { title: "📜 toadgod spoke", body: "\"patience 🔵 strength\" — toadgod. two words, one path. walk it once more today.", source: { handle: "toadgod1017", postId: 67 } },
  { title: "📜 toadgod spoke", body: "\"toad lore. study it.\" — toadgod. today's scroll lies open, waiting.", source: { handle: "toadgod1017", postId: 137 } },
  { title: "📜 toadgod spoke", body: "\"dont fade the blue frog\" — toadgod. the blue frog still watches the reeds. answer it.", source: { handle: "toadgod1017", postId: 139 } },
  { title: "📜 toadgod spoke", body: "\"death before dishonor\" — toadgod. the code is old. the gate is open. return with honor.", source: { handle: "toadgod1017", postId: 130 } },
  { title: "📜 toadgod spoke", body: "\"be ready for e3.\" — toadgod. readiness is built one dawn at a time. this is one.", source: { handle: "toadgod1017", postId: 54 } },
  { title: "📜 toadgod spoke", body: "\"did you believe?\" — toadgod. the faithful return. the runes remember who did.", source: { handle: "toadgod1017", postId: 36 } },
  { title: "📜 a toadgod riddle", body: "\"As a toad bides time in a serene glade, I teach patience, let frail grips fade…\" what am I? open the pond.", source: { handle: "toadgod1017", postId: 125 } },
  { title: "📜 a toadgod riddle", body: "\"I leap like a toad, from rich to less, sharing treasures that gold can't assess.\" what am I? answer within.", source: { handle: "toadgod1017", postId: 126 } },
  { title: "📜 from the hush before dawn", body: "\"a timely adversity. never goes to waste.\" — a hush before dawn. turn today's into strength.", source: { handle: "ahushbeforedawn", postId: 10 } },

  // Inspired lore: original lines in the toad voice. Never presented as quotes.
  { title: "🍃 the leaf has moved", body: "the pond is still, yet a leaf has drifted. taboshi waits at the shore where your points gather." },
  { title: "🍃 fed twice", body: "carved on the first lily pad: the patient toad is fed twice. return, and be fed." },
  { title: "🍃 one eye open", body: "beneath the torii the blue toad opens one eye. your name is on the ledger this dawn." },
  { title: "🍃 three runes hum", body: "toby. taboshi. patience. three runes hum in the reeds, and one glows brighter for you." },
  { title: "🍃 the season, not the fly", body: "frogs leap for the fly. toads wait for the season. the season is turning. come see." },
  { title: "🍃 the mist thins", body: "at sunrise the mist over tobyworld thins. read the runes before it thickens again." },
  { title: "🍃 seven circles", body: "a koi circles the lily pad seven times, then is gone. cast the elemental runes while it lingers." },
  { title: "🍃 a harvest, not a gift", body: "satoby is not a gift. it is a harvest. sow one visit today. the pond remembers each step." },
  { title: "🍃 the unswept leaf", body: "the sensei sweeps the shrine steps and leaves one leaf unswept. it is yours. come claim it." },
  { title: "🍃 the chain remembers", body: "the old ones say the chain forgets no one who returns. your gathering awaits at the pond." },
  { title: "🍃 petals on still water", body: "cherry petals settle on still water. each ripple is a point unclaimed. listen for yours." },
  { title: "🍃 lantern at the gate", body: "a lantern burns low at the gate. bring your patience, and it burns again for you." },
  { title: "🍃 when no one watches", body: "not all who hold are bushido. bushido returns when no one is watching. the pond sees." },
  { title: "🍃 a single leaf", body: "a single leaf carries a toad across the pond. a single visit carries you toward satoby." },
  { title: "🍃 one of 777 dawns", body: "the scrolls speak of 777 dawns. this is one of them. enter beneath the gate." },
  { title: "🍃 the reeds part", body: "the reeds part for those who kneel daily. your elemental runes have been reforged." },
  { title: "🍃 rhythm, not rush", body: "there is no rush in tobyworld, only rhythm. today's beat is yours to keep. gather." },
  { title: "🍃 the blue toad dreams", body: "the blue toad dreams of leaves falling upward. wake, and find what the pond left you." },
  { title: "🍃 the leaf that never withers", body: "patience is the leaf that never withers. water it today with a single visit." },
  { title: "🍃 the pads know the way", body: "fog hides the far shore, but the lily pads know the way. step onto today's pad." },
  { title: "🍃 written in pond ink", body: "written in pond ink: points ripen overnight. gather them before the sun is high." },
  { title: "🍃 the samurai toad", body: "the samurai toad bows to no fly. he bows to the dawn, then gathers. be like him." },
  { title: "🍃 a rune cracks open", body: "somewhere in the deep a rune cracks open. it shows itself only to those who return." },
  { title: "🍃 the lotus asks no one", body: "the lotus does not ask the pond's permission to bloom. neither should you. claim today." },
  { title: "🍃 counted in leaves", body: "the pond counts in leaves, not coins. one more leaf has fallen for you today." },
  { title: "🍃 dew on the lily pad", body: "moonlight on the shrine roof. dew on the lily pad. your name on the ledger. return." },
  { title: "🍃 the tea is poured", body: "the tea is poured. the runes are warm. the sensei asks: will the toad arrive on time?" },
  { title: "🍃 one line of lore", body: "each dawn the pond writes one line of lore. today's line is unfinished without you." },
  { title: "🍃 the toad says nothing", body: "a frog asks the toad why he waits. the toad says nothing, and is rewarded. go and see." },
  { title: "🍃 the mist parts", body: "beyond the torii the mist parts for the disciplined. your daily gathering is ready." },
  { title: "🍃 still water, deep roots", body: "still water hides deep roots. what grows slowly in the pond does not wash away." },
  { title: "🍃 the bell at first light", body: "a temple bell at first light. one ring for those who stayed. one ring for you." },
  { title: "🍃 the stone in the stream", body: "the stream rushes past the stone and the stone remains. remain, and gather today." },
  { title: "🍃 a hush before dawn", body: "in the hush before dawn the toads gather quietly. join them before the pond wakes." },
  { title: "🍃 the shore keeps count", body: "every footprint on the shore is kept. today's waits to be pressed into the sand." },
  { title: "🍃 the runes are cast", body: "the elemental runes are laid out on the stone. one is turned toward you. come read it." },
  { title: "🍃 the long game", body: "short minds waver. patient ones are paid in seasons. this season is still unfolding." },
  { title: "🍃 the old pond", body: "an old pond. a toad. the sound of water. one quiet visit is the whole poem today." },
  { title: "🍃 roots before blossoms", body: "the tree spends winters on roots, springs on blossoms. tend your roots today." },
  { title: "🍃 the gate stays open", body: "the gate does not close on the faithful. it waits, like the toad. step through." },
]

/** Stride coprime with the pool size: consecutive days land far apart in the list. */
const DAILY_STRIDE = 17

/**
 * Deterministic daily pick: (day × stride) mod N with gcd(stride, N) = 1 visits every
 * message exactly once per N days, so nothing repeats within N (≥ 50) days, with no
 * history table needed. Quotes and inspired lines interleave because the stride hops.
 */
export function dailyMessageIndex(dayNumber: number): number {
  const n = DAILY_MESSAGES.length
  let stride = DAILY_STRIDE % n || 1
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  while (gcd(stride, n) !== 1) stride++
  return (((dayNumber * stride) % n) + n) % n
}

export const LORE_RIDDLES: LoreRiddle[] = [
  {
    id: "patience",
    title: "The Unpaid Wage",
    emoji: "🔺",
    riddle: "I have no coin, yet I pay the patient. I have no voice, yet Toadgod speaks through me. I wither for the hasty and bloom for the still. What am I?",
    answer: "Patience",
  },
  {
    id: "taboshi-leaf",
    title: "One Leaf, No Tree",
    emoji: "🍃",
    riddle: "One leaf, no tree. Held by many, owned by none. I fell before the harvest, and the harvest follows me. Name me.",
    answer: "Taboshi, the leaf",
  },
  {
    id: "blue-toad",
    title: "Blue as the Dawn Pond",
    emoji: "🟦",
    riddle: "Blue as the dawn pond, quiet as the mist. Born of the people, I belong to no king. Frogs mock me; toads follow me. Who am I?",
    answer: "Toby, the blue toad",
  },
  {
    id: "satoby",
    title: "Counted in Seasons",
    emoji: "🌾",
    riddle: "I am counted in sats but earned in seasons. I come to those who kept the leaf when the fire came. What am I?",
    answer: "Satoby",
  },
  {
    id: "lily-pad",
    title: "Float, Never Drift",
    emoji: "🪷",
    riddle: "I float yet never drift. I carry the toad but not the fly. Step on me each dawn and the far shore draws near. What am I?",
    answer: "The lily pad",
  },
  {
    id: "torii-gate",
    title: "Two Pillars",
    emoji: "⛩️",
    riddle: "Two pillars, one crossing, no walls. All who pass beneath me are changed, yet I hold nothing back. What am I?",
    answer: "The torii gate",
  },
  {
    id: "three-sisters",
    title: "Three Sisters in the Reeds",
    emoji: "🌀",
    riddle: "Three sisters hum in the reeds. One is a name, one is a leaf, one is a virtue. Say all three and the runes awaken.",
    answer: "TOBY, TABOSHI, PATIENCE",
  },
  {
    id: "seven-sevens",
    title: "Seven, Seven, Seven",
    emoji: "ᛟ",
    riddle: "Seven, then seven, then seven. Not a number but a season. Not luck but a promise. What do the elders whisper?",
    answer: "777",
  },
  {
    id: "the-mist",
    title: "The Far Shore",
    emoji: "🌫️",
    riddle: "I hide the far shore yet reveal the path. Fools curse me; the bushido wait me out. Each dawn I thin. What am I?",
    answer: "The mist",
  },
  {
    id: "the-scroll",
    title: "Written on the Water",
    emoji: "📜",
    riddle: "I am written, never spoken. Toadgod left me on the water. Unroll me and I carry you forward. What am I?",
    answer: "The scroll",
  },
  {
    id: "bushido-code",
    title: "The Last Leap",
    emoji: "⚔️",
    riddle: "The frog leaps first and eats today. I leap last and eat for all seasons. What code do I follow?",
    answer: "Bushido",
  },
  {
    id: "the-disciplined-toad",
    title: "One Reflection",
    emoji: "🐸",
    riddle: "The pond holds a thousand reflections, but only one returns each dawn. Who is it?",
    answer: "You, the disciplined toad",
  },
]

/** Days since the Unix epoch in UTC, so every channel picks the same entry on a given day. */
export function utcDayNumber(date: Date = new Date()): number {
  return Math.floor(date.getTime() / 86_400_000)
}

/** Deterministic daily pick; no repeat within DAILY_MESSAGES.length days. */
export function pickDailyMessage(date: Date = new Date()): { index: number; message: DailyMessage } {
  const index = dailyMessageIndex(utcDayNumber(date))
  return { index, message: DAILY_MESSAGES[index] }
}

/** Riddle ids that have artwork in /public/riddles/<id>.<ext>. Add an entry when you drop an image in. */
export const RIDDLE_IMAGE_FILES: Record<string, string> = {
  // Filename (any extension) inside public/riddles/. Images are 1200x800 (3:2) for fc:miniapp embeds.
  "satoby": "satoby.jpg",
  "the-disciplined-toad": "the-disciplined-toad.jpg",
  "the-scroll": "the-scroll.jpg",
  "seven-sevens": "seven-sevens.jpg",
  "torii-gate": "torii-gate.jpg",
  "the-mist": "the-mist.jpg",
}

export const RIDDLE_FALLBACK_IMAGE = "/bushido-toad-tracker-og.jpg?v=2"

/** Absolute (or root-relative when no base) image URL for a riddle, with fallback to the app OG card. */
export function riddleImageUrl(riddle: LoreRiddle, baseUrl = ""): string {
  const path = riddle.image ?? (RIDDLE_IMAGE_FILES[riddle.id] ? `/riddles/${RIDDLE_IMAGE_FILES[riddle.id]}` : RIDDLE_FALLBACK_IMAGE)
  return path.startsWith("http") ? path : `${baseUrl}${path}`
}

/** Shareable landing page whose OG / fc:frame embed shows the riddle's image. */
export function riddleShareUrl(riddle: LoreRiddle, baseUrl: string): string {
  return `${baseUrl}/share/riddle/${riddle.id}`
}

export function findRiddle(id: string | null | undefined): LoreRiddle | undefined {
  return id ? LORE_RIDDLES.find((r) => r.id === id) : undefined
}

// mulberry32: tiny deterministic PRNG so every server and client agrees on the order.
function prng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// One fixed shuffle of the pool (seeded, so server and client agree). Walking it by
// UTC day means every riddle appears exactly once per N days and the gap between two
// showings of the same riddle is always exactly N days, across cycle boundaries too.
const RIDDLE_ORDER: number[] = (() => {
  const n = LORE_RIDDLES.length
  const order = Array.from({ length: n }, (_, i) => i)
  const rand = prng(0x70ad1017)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
})()

/**
 * The riddle of the day, keyed on the UTC day number (not the notification message
 * index, not build time). No riddle repeats until the whole pool has had its day.
 * Appending new riddles to LORE_RIDDLES extends the pool automatically.
 */
export function pickDailyRiddle(day: number | Date = new Date()): { index: number; riddle: LoreRiddle } {
  const d = typeof day === "number" ? day : utcDayNumber(day)
  const n = RIDDLE_ORDER.length
  const index = RIDDLE_ORDER[((d % n) + n) % n]
  return { index, riddle: LORE_RIDDLES[index] }
}

/** @deprecated use pickDailyRiddle. Kept for callers passing an explicit index. */
export function pickRiddle(seed: number): { index: number; riddle: LoreRiddle } {
  const index = ((seed % LORE_RIDDLES.length) + LORE_RIDDLES.length) % LORE_RIDDLES.length
  return { index, riddle: LORE_RIDDLES[index] }
}

/** Cast / post / copy text for a riddle. The link carries the riddle image as its embed. */
export function riddleShareText(riddle: LoreRiddle, shareUrl?: string): string {
  const lines = [
    `${riddle.emoji} a riddle from the sacred pond 🐸`,
    "",
    riddle.riddle,
    "",
    "only those who study the lore will understand. 📜",
    "answer beneath the torii ⛩️ keep it to yourself. 🤫",
    "",
    "🔺🍃🟦 bushidØ toadz",
  ]
  if (shareUrl) lines.push(shareUrl)
  return lines.join("\n")
}
