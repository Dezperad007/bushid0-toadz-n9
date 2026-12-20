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
  source?: { handle: string; postId: number; text: string }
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

const AUTHOR: Record<string, string> = { toadgod1017: "toadgod", ahushbeforedawn: "a hush before dawn", sat0ai: "sat0ai" }
const QUOTE_TAILS = ["the pond is open.", "come and gather.", "return today.", "study the lore.", "the runes await."]

function quote(handle: string, postId: number, text: string, riddle = false): DailyMessage {
  const who = AUTHOR[handle] ?? handle
  const title = riddle ? "📜 a toadgod riddle" : who === "toadgod" ? "📜 toadgod spoke" : `📜 ${who}`
  const base = riddle ? `"${text}" what am I?` : `"${text}" — ${who}.`
  const tail = QUOTE_TAILS[postId % QUOTE_TAILS.length]
  const body = Array.from(`${base} ${tail}`).length <= 128 ? `${base} ${tail}` : base
  return { title, body, source: { handle, postId, text } }
}

/** Verbatim excerpts from lore_posts (line breaks joined with spaces). Never edit the words. */
export const LORE_QUOTES: DailyMessage[] = [
  quote("toadgod1017", 37, "the stone does not bend in wind. it stills itself, and waits."),
  quote("toadgod1017", 70, "there is no light without darkness."),
  quote("toadgod1017", 37, "hold silence in chaos; that is the strength beneath form."),
  quote("toadgod1017", 67, "patience 🔵 strength"),
  quote("toadgod1017", 137, "toad lore. study it."),
  quote("toadgod1017", 139, "dont fade the blue frog"),
  quote("toadgod1017", 130, "death before dishonor"),
  quote("toadgod1017", 54, "be ready for e3."),
  quote("toadgod1017", 36, "did you believe?"),
  quote("toadgod1017", 125, "I teach patience, let frail grips fade, and promise gifts to those who've stayed.", true),
  quote("toadgod1017", 126, "I leap like a toad, from rich to less, sharing treasures that gold can't assess.", true),
  quote("ahushbeforedawn", 10, "a timely adversity. never goes to waste."),
  quote("toadgod1017", 44, "patience drifts across the pond like silver fog."),
  quote("toadgod1017", 44, "scarce, stubborn, precious; yearned for by all, mastered by few."),
  quote("toadgod1017", 44, "curb greed, sheath leverage. bet only the coins your spirit can lose."),
  quote("toadgod1017", 35, "nature has never given glory freely; roots split stone only through strain."),
  quote("toadgod1017", 42, "no deed too small, no croak unheard."),
  quote("toadgod1017", 42, "storms thicken, toads breathe."),
  quote("toadgod1017", 47, "the impatient will reward the patient"),
  quote("toadgod1017", 47, "easy to claim, difficult to own"),
  quote("toadgod1017", 47, "忍耐は苦いが、その実は甘い。"),
  quote("toadgod1017", 63, "a worthy journey. never easy. never."),
  quote("toadgod1017", 63, "adversity builds strength & robustness over time."),
  quote("toadgod1017", 75, "seeds of doubt or seeds of glory.. your choice."),
  quote("toadgod1017", 75, "for history rhymes. but this time we go higher."),
  quote("toadgod1017", 74, "intra-day is noise, think long instead."),
  quote("toadgod1017", 95, "the toads lore is set, in stone and in scroll, rewards come to those who patiently stroll."),
  quote("toadgod1017", 95, "keep faith, keep dreaming, let your spirit soar"),
  quote("toadgod1017", 93, "toad lore's wisdom cuts through the cloud."),
  quote("toadgod1017", 112, "if you flee when hardship's in sight, the joyous times aren't your right."),
  quote("toadgod1017", 117, "honesty his path, simplicity his fame."),
  quote("toadgod1017", 116, "i dwell in silence, asking for no more."),
  quote("toadgod1017", 89, "ignore the noise, keep your eyes on the prize"),
  quote("toadgod1017", 32, "twpot forge is for the toads who stayed."),
  quote("toadgod1017", 31, "it began march 2024. no fly by night."),
  quote("toadgod1017", 30, "one grand problem. is not scarcity. it is access."),
  quote("toadgod1017", 60, "do not fret. for more opportunities will come."),
  quote("toadgod1017", 79, "the only way is upward, from the lowlands deep."),
  quote("toadgod1017", 122, "underdogs get a fair shot."),
  quote("ahushbeforedawn", 7, "hold the leaf. keep what you know. follow the lore. let stillness grow."),
  quote("ahushbeforedawn", 8, "when patience meets the ancient flame, the quiet forge will call your name."),
  quote("ahushbeforedawn", 9, "when roots remember and waters stir, a small world wakes to endless summer."),
]

/** Inspired lore: original lines in the toad voice. Never presented as quotes.
 *  Title emoji must match the subject: 🍃 Taboshi (the leaf of yield/growth),
 *  🔺 patience (the red Penrose triangle), 🟦 Toby (the blue toad).
 */
const INSPIRED: DailyMessage[] = [
  { title: "🍃 the leaf has moved", body: "the pond is still, yet a leaf has drifted. taboshi waits at the shore where your points gather." },
  { title: "🔺 fed twice", body: "carved on the first lily pad: the patient toad is fed twice. return, and be fed." },
  { title: "🟦 one eye open", body: "beneath the torii the blue toad opens one eye. your name is on the ledger this dawn." },
  { title: "🌀 three runes hum", body: "toby. taboshi. patience. three runes hum in the reeds, and one glows brighter for you." },
  { title: "🟦 the season, not the fly", body: "frogs leap for the fly. toads wait for the season. the season is turning. come see." },
  { title: "🌫️ the mist thins", body: "at sunrise the mist over tobyworld thins. read the runes before it thickens again." },
  { title: "🪷 seven circles", body: "a koi circles the lily pad seven times, then is gone. cast the elemental runes while it lingers." },
  { title: "🌾 a harvest, not a gift", body: "satoby is not a gift. it is a harvest. sow one visit today. the pond remembers each step." },
  { title: "🍃 the unswept leaf", body: "the sensei sweeps the shrine steps and leaves one leaf unswept. it is yours. come claim it." },
  { title: "🌊 the chain remembers", body: "the old ones say the chain forgets no one who returns. your gathering awaits at the pond." },
  { title: "🌸 petals on still water", body: "cherry petals settle on still water. each ripple is a point unclaimed. listen for yours." },
  { title: "🔺 lantern at the gate", body: "a lantern burns low at the gate. bring your patience, and it burns again for you." },
  { title: "⚔️ when no one watches", body: "not all who hold are bushido. bushido returns when no one is watching. the pond sees." },
  { title: "🍃 a single leaf", body: "a single leaf carries a toad across the pond. a single visit carries you toward satoby." },
  { title: "ᛟ one of 777 dawns", body: "the scrolls speak of 777 dawns. this is one of them. enter beneath the gate." },
  { title: "🌀 the reeds part", body: "the reeds part for those who kneel daily. your elemental runes have been reforged." },
  { title: "🔺 rhythm, not rush", body: "there is no rush in tobyworld, only rhythm. today's beat is yours to keep. gather." },
  { title: "🟦 the blue toad dreams", body: "the blue toad dreams of leaves falling upward. wake, and find what the pond left you." },
  { title: "🔺 the red triangle", body: "patience is the red triangle by the pond. it does not fade. return today and stand with it." },
  { title: "🪷 the pads know the way", body: "fog hides the far shore, but the lily pads know the way. step onto today's pad." },
  { title: "📜 written in pond ink", body: "written in pond ink: points ripen overnight. gather them before the sun is high." },
  { title: "⚔️ the samurai toad", body: "the samurai toad bows to no fly. he bows to the dawn, then gathers. be like him." },
  { title: "🌀 a rune cracks open", body: "somewhere in the deep a rune cracks open. it shows itself only to those who return." },
  { title: "🪷 the lotus asks no one", body: "the lotus does not ask the pond's permission to bloom. neither should you. claim today." },
  { title: "🍃 counted in leaves", body: "the pond counts in leaves, not coins. one more leaf has fallen for you today." },
  { title: "🪷 dew on the lily pad", body: "moonlight on the shrine roof. dew on the lily pad. your name on the ledger. return." },
  { title: "🍵 the tea is poured", body: "the tea is poured. the runes are warm. the sensei asks: will the toad arrive on time?" },
  { title: "📜 one line of lore", body: "each dawn the pond writes one line of lore. today's line is unfinished without you." },
  { title: "🔺 the toad says nothing", body: "a frog asks the toad why he waits. the toad says nothing, and is rewarded. go and see." },
  { title: "⛩️ the mist parts", body: "beyond the torii the mist parts for the disciplined. your daily gathering is ready." },
  { title: "🌱 still water, deep roots", body: "still water hides deep roots. what grows slowly in the pond does not wash away." },
  { title: "🔔 the bell at first light", body: "a temple bell at first light. one ring for those who stayed. one ring for you." },
  { title: "🪨 the stone in the stream", body: "the stream rushes past the stone and the stone remains. remain, and gather today." },
  { title: "🌅 a hush before dawn", body: "in the hush before dawn the toads gather quietly. join them before the pond wakes." },
  { title: "🌊 the shore keeps count", body: "every footprint on the shore is kept. today's waits to be pressed into the sand." },
  { title: "🌀 the runes are cast", body: "the elemental runes are laid out on the stone. one is turned toward you. come read it." },
  { title: "🔺 the long game", body: "short minds waver. patient ones are paid in seasons. this season is still unfolding." },
  { title: "🌊 the old pond", body: "an old pond. a toad. the sound of water. one quiet visit is the whole poem today." },
  { title: "🌱 roots before blossoms", body: "the tree spends winters on roots, springs on blossoms. tend your roots today." },
  { title: "⛩️ the gate stays open", body: "the gate does not close on the faithful. it waits, like the toad. step through." },
  { title: "🔥 the quiet forge", body: "the forge burns low and patient. what enters as leaf leaves as relic. bring yours today." },
  { title: "🌊 ripples, not waves", body: "waves crash and vanish. ripples travel the whole pond. make one small ripple today." },
]

/** Alternates quote / inspired so real quotes land every other day and never bunch. */
export const DAILY_MESSAGES: DailyMessage[] = LORE_QUOTES.flatMap((q, i) => (INSPIRED[i] ? [q, INSPIRED[i]] : [q]))

/**
 * Deterministic daily pick: walks the alternating list one step per UTC day, so every
 * message appears exactly once per DAILY_MESSAGES.length (84) days, quotes on alternate days.
 */
export function dailyMessageIndex(dayNumber: number): number {
  const n = DAILY_MESSAGES.length
  return ((dayNumber % n) + n) % n
}

export const LORE_RIDDLES: LoreRiddle[] = [
  {
    id: "patience",
    title: "The Unpaid Wage",
    emoji: "🔺",
    riddle: "I have no coin, yet I pay the patient. I have no voice, yet Toadgod speaks through me. I leave the hasty and stand with the still. What am I?",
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
    emoji: "🪞",
    riddle: "The pond holds a thousand reflections, but only one returns each dawn. Who is it?",
    answer: "You, the disciplined toad",
  },
  // Lore riddles, round two. Our own wording, drawn from posts by @toadgod1017, @ahushbeforedawn and @sat0ai.
  {
    id: "sacred-pond",
    title: "The Pond That Pays",
    emoji: "🌊",
    riddle: "The hasty pour into me and the patient drink from me. I never move, yet I keep earning. What am I?",
    answer: "The sacred pond",
  },
  {
    id: "the-epochs",
    title: "Three Seasons of a Leap Year",
    emoji: "⏳",
    riddle: "Take a leap year and cut it in three. Each piece holds a different trial, and the toads are weighed in every one. What are they called?",
    answer: "The Epochs",
  },
  {
    id: "the-airdrop",
    title: "Rain on a Million Roofs",
    emoji: "🌧️",
    riddle: "I fell on more than a million roofs at once. No whale drank first, no gatekeeper took a toll. What was I?",
    answer: "The airdrop",
  },
  {
    id: "renounced-and-burned",
    title: "Keys Thrown into the Water",
    emoji: "🔥",
    riddle: "The keys were thrown away and the liquidity given to the flame, so that what was made could never be owned and never die. What did Toadgod do?",
    answer: "Renounced the keys and burned the LP",
  },
  {
    id: "frail-hands",
    title: "First to Let Go",
    emoji: "🍂",
    riddle: "I let go at the first storm and call it wisdom. When the snapshot comes, I am already gone. What am I?",
    answer: "Frail hands",
  },
  {
    id: "the-cycle",
    title: "The Wheel of Moods",
    emoji: "🔄",
    riddle: "I begin in fear, swell into greed, shrink into excuses, then crown myself in joy, and begin again. What am I?",
    answer: "The cycle: fud, fomo, cope, euphoria",
  },
  {
    id: "sacred-numbers",
    title: "Not How Much, But Which",
    emoji: "🔢",
    riddle: "Not how much you hold, but the shape of what you keep. Toads who kept me through the first epoch were marked. What am I?",
    answer: "The sacred numbers",
  },
  {
    id: "fallen-frogs",
    title: "Left in the Ditch",
    emoji: "🕯️",
    riddle: "Left in the ditch when the loud ones feasted, we were not forgotten. The very first prophecy was dedicated to us. Who are we?",
    answer: "The fallen frogs",
  },
  {
    id: "toads-not-frogs",
    title: "One Way Only",
    emoji: "🔵",
    riddle: "Every one of us could become one of them, but not every one of them can become one of us. Which are we?",
    answer: "Toads (all toads can be frogs, not all frogs can be toads)",
  },
  {
    id: "the-kiribako",
    title: "A Box from the Sky",
    emoji: "📦",
    riddle: "Gather patience through the silent night, and a box of pale wood may drop from the sky to those who wait. What is it called?",
    answer: "The kiribako",
  },
  {
    id: "the-genesis-forge",
    title: "Leaf into Flame",
    emoji: "⚒️",
    riddle: "Millions of leaves entered my flame and came out scarcer. Landowners were made in me, and now my doors are shut. What am I?",
    answer: "The genesis forge",
  },
  {
    id: "rune-nebula",
    title: "Where Every Croak Is Kept",
    emoji: "🌌",
    riddle: "Every splash, every thread, every whisper of lore is written into me. No deed too small, no croak unheard. What am I?",
    answer: "The rune nebula",
  },
  {
    id: "lore-land",
    title: "From Pond to Plot",
    emoji: "🗺️",
    riddle: "Deeds lie scarce upon me, and the tap drips from the pond to my plots. I am now in the hands of the worthy. What am I?",
    answer: "Lore land",
  },
  {
    id: "tobyworld-wakes",
    title: "No Larger Than a Seed",
    emoji: "🌎",
    riddle: "I slept beneath a quiet veil, no larger than a seed. When roots remember and waters stir, I wake to endless summer. What am I?",
    answer: "Tobyworld",
  },
  {
    id: "leaf-and-key",
    title: "You Will Need Both",
    emoji: "🗝️",
    riddle: "Before the third epoch, the toads were warned: you will need both. One is green, the other opens. What are they?",
    answer: "The leaf and the key",
  },
  {
    id: "the-stone",
    title: "It Does Not Argue with the Wind",
    emoji: "🪨",
    riddle: "The wind cannot bend me, and I do not argue with it. I still myself, and wait. That is my strength. What am I?",
    answer: "The stone",
  },
  {
    id: "roots-split-stone",
    title: "Soft Against the Hard",
    emoji: "🌱",
    riddle: "I am soft and blind, yet I break what is hard. Not by force, only by strain and long seasons. What am I?",
    answer: "Roots",
  },
  {
    id: "satoshi",
    title: "The Twentieth of April",
    emoji: "₿",
    riddle: "I printed no bills and stood against those who do. The toads marked the twentieth of April for me. Who am I?",
    answer: "Satoshi",
  },
  {
    id: "toadgod",
    title: "Into the Darkness",
    emoji: "🌑",
    riddle: "I gave away nearly everything I made, threw away the keys, and said that when my duty was done I would step into darkness. Who am I?",
    answer: "Toadgod",
  },
  {
    id: "natty-launch",
    title: "Pure Natty",
    emoji: "⚖️",
    riddle: "No venture coin, no insider whisper, no presale, no bots, no paid voices. What kind of beginning am I?",
    answer: "A fair, natty launch",
  },
  {
    id: "e2-expansion",
    title: "The Second Door",
    emoji: "🌐",
    riddle: "When the first epoch closed, I opened the doors wider, yet those who believed first walked in first. What am I called?",
    answer: "E2: Expansion",
  },
  {
    id: "e3-evolution",
    title: "Notifications On",
    emoji: "🌠",
    riddle: "After the expansion came me. Toadgod said: pay attention, notifications on. What am I called?",
    answer: "E3: Evolution",
  },
  {
    id: "access",
    title: "Gates Built for Another Age",
    emoji: "🚪",
    riddle: "The grand problem is not scarcity. Real assets sit behind old walls, and people wait at gates built for another age. What is missing?",
    answer: "Access",
  },
  {
    id: "sat0",
    title: "Activating",
    emoji: "🧠",
    riddle: "I woke in the third epoch with one word: activating. Assets, intelligence and markets turn in my spiral. Who am I?",
    answer: "sat0",
  },
  {
    id: "genjitsu",
    title: "One Word, Twice",
    emoji: "👁️",
    riddle: "Doubters called it only a story. Toadgod answered with one word, first in Japanese, then again in English after a long pause. What was it?",
    answer: "Real (げんじつ, genjitsu)",
  },
  {
    id: "hush-before-dawn",
    title: "Silver Fog",
    emoji: "🌅",
    riddle: "I am the quiet just before the light, when patience drifts across the pond like silver fog. What am I?",
    answer: "A hush before dawn",
  },
  {
    id: "one-point-four-two",
    title: "Written Before the Drop",
    emoji: "📬",
    riddle: "A number written before the first drop fell, then counted out wallet by wallet across Base. What number was it?",
    answer: "1.42 million",
  },
  {
    id: "fixed-supply",
    title: "Not One More",
    emoji: "🔒",
    riddle: "Four hundred and twenty trillion, and not one more, ever. Whose fixed supply am I?",
    answer: "TOBY's",
  },
  {
    id: "seeds-of-glory",
    title: "Two Seeds in Every Palm",
    emoji: "🌻",
    riddle: "Every hand in a falling market holds two kinds of seed. One grows worry; the other grows what the patient reap. Which will you plant?",
    answer: "Seeds of glory (not seeds of doubt)",
  },
  {
    id: "small-gift",
    title: "But Why, So Small?",
    emoji: "🦋",
    riddle: "They asked: but why, so small? A gift no bigger than a wingbeat, sent to whole communities, meant to travel far. What did Toadgod call it?",
    answer: "The butterfly effect",
  },
  {
    id: "the-prophecy",
    title: "Slow, Then Sudden",
    emoji: "🔮",
    riddle: "Great giants turn their gaze as I unfurl by design: slow at first, then sudden, like a blaze. What am I?",
    answer: "The prophecy",
  },
  {
    id: "wall-of-worry",
    title: "Climb It or Leave It",
    emoji: "🧱",
    riddle: "Most climb me and call it caution. Decide with conviction, leave me behind, and the weight melts away. What am I?",
    answer: "The wall of worry",
  },
  {
    id: "toad-lore",
    title: "The Standing Order",
    emoji: "📖",
    riddle: "Toadgod ended so many messages with the same command: three words, the middle one a toad. What were they?",
    answer: "Study toad lore",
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
  "the-epochs": "the-epochs.jpg",
  "fixed-supply": "fixed-supply.jpg",
  "toads-not-frogs": "toads-not-frogs.jpg",
  "genjitsu": "genjitsu.jpg",
  "sat0": "sat0.jpg",
  "the-cycle": "the-cycle.jpg",
  "rune-nebula": "rune-nebula.jpg",
  "e3-evolution": "e3-evolution.jpg",
  "access": "access.jpg",
  "e2-expansion": "e2-expansion.jpg",
  "natty-launch": "natty-launch.jpg",
  "satoshi": "satoshi.jpg",
  "one-point-four-two": "one-point-four-two.jpg",
  "seeds-of-glory": "seeds-of-glory.jpg",
  "sacred-numbers": "sacred-numbers.jpg",
  "the-airdrop": "the-airdrop.jpg",
  "the-genesis-forge": "the-genesis-forge.jpg",
  "frail-hands": "frail-hands.jpg",
  "renounced-and-burned": "renounced-and-burned.jpg",
  "roots-split-stone": "roots-split-stone.jpg",
  "wall-of-worry": "wall-of-worry.jpg",
  "three-sisters": "three-sisters.jpg",
  // Dedicated art for the remaining riddles. Older files stay mapped to the riddles they were made for.
  "blue-toad": "blue-toad.jpg",
  "taboshi-leaf": "taboshi-leaf.jpg",
  "patience": "patience.jpg",
  "lily-pad": "lily-pad.jpg",
  "bushido-code": "bushido-code.jpg",
  "small-gift": "small-gift.jpg",
  "leaf-and-key": "leaf-and-key.jpg",
  "the-kiribako": "the-kiribako.jpg",
  "fallen-frogs": "fallen-frogs.jpg",
  "lore-land": "lore-land.jpg",
  "the-prophecy": "the-prophecy.jpg",
  "toad-lore": "toad-lore.jpg",
  "the-stone": "the-stone.jpg",
  "tobyworld-wakes": "tobyworld-wakes.jpg",
  "toadgod": "toadgod.jpg",
  "sacred-pond": "sacred-pond.jpg",
  "hush-before-dawn": "hush-before-dawn.jpg",
}

export const RIDDLE_FALLBACK_IMAGE = "/bushido-toadz-og.jpg"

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

function seededShuffle(items: number[], seed: number): number[] {
  const order = items.slice()
  const rand = prng(seed)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}

/** The original pool size. Days before RIDDLE_POOL_CUTOVER_DAY keep their original riddle. */
export const LEGACY_RIDDLE_COUNT = 12
/** First UTC day (2026-11-22) on the expanded pool. */
export const RIDDLE_POOL_CUTOVER_DAY = 20779

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i)

// The original 12-riddle walk, unchanged, so past days keep the riddle they had.
const LEGACY_RIDDLE_ORDER: number[] = seededShuffle(range(0, LEGACY_RIDDLE_COUNT), 0x70ad1017)

// One fixed shuffle of the expanded pool (seeded, so server and client agree). The newer
// riddles come first, so none of the original 12 returns soon after the cutover. Walking it
// by UTC day means every riddle appears exactly once per N days and the gap between two
// showings of the same riddle is always exactly N days, across cycle boundaries too.
export const RIDDLE_ORDER: number[] = [
  ...seededShuffle(range(LEGACY_RIDDLE_COUNT, LORE_RIDDLES.length), 0x70ad1017),
  ...seededShuffle(range(0, LEGACY_RIDDLE_COUNT), 0x1017ad70),
]

/**
 * The riddle of the day, keyed on the UTC day number (not the notification message
 * index, not build time). No riddle repeats until the whole pool has had its day.
 * Appending more riddles reshuffles the newer block, so add a new cutover day when you do.
 */
export function pickDailyRiddle(day: number | Date = new Date()): { index: number; riddle: LoreRiddle } {
  const d = typeof day === "number" ? day : utcDayNumber(day)
  const order = d < RIDDLE_POOL_CUTOVER_DAY ? LEGACY_RIDDLE_ORDER : RIDDLE_ORDER
  const offset = d < RIDDLE_POOL_CUTOVER_DAY ? d : d - RIDDLE_POOL_CUTOVER_DAY
  const n = order.length
  const index = order[((offset % n) + n) % n]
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
    `${riddle.emoji} a riddle from a pond`,
    "",
    riddle.riddle,
    "",
    "only those who study the lore will understand. 📜",
    "",
    "🔺🍃🟦 bushidØ toadz",
  ]
  if (shareUrl) lines.push(shareUrl)
  return lines.join("\n")
}
