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
}

export interface LoreRiddle {
  riddle: string
  answer: string
}

export const DAILY_MESSAGES: DailyMessage[] = [
  { title: "The Pond Stirs", body: "The pond is still, yet the leaf has moved. Taboshi drifts toward the shore where your points wait." },
  { title: "Toadgod's Whisper", body: "Toadgod carved it on the first lily pad: the patient toad is fed twice. Return and gather." },
  { title: "Beneath the Torii", body: "Beneath the torii, the blue toad opens one eye. Something in the ledger bears your name today." },
  { title: "Three Runes Hum", body: "Three runes hum in the reeds: TOBY, TABOSHI, PATIENCE. One glows brighter for you this dawn." },
  { title: "Frogs Leap, Toads Wait", body: "Frogs leap for the fly. Toads wait for the season. Which will you be? The tracker keeps count." },
  { title: "Mist Over Tobyworld", body: "The mist over Tobyworld thins at sunrise. Read the scroll before it thickens again." },
  { title: "Seven Circles", body: "A koi circles beneath the lily pad seven times. Seven is a sign. Roll the dice today." },
  { title: "Satoby Rising", body: "Satoby is not a gift but a harvest. Sow your daily visit; the pond remembers every step." },
  { title: "The Unswept Leaf", body: "The sensei sweeps the shrine steps and leaves one leaf unswept. It is yours. Come claim it." },
  { title: "The Old Toad Speaks", body: "The old toad speaks rarely: 'The chain forgets no one who returns.' Your gathering awaits." },
  { title: "Petals on Still Water", body: "Cherry petals settle on still water. Each ripple is a point unclaimed. Listen for yours." },
  { title: "Lantern at the Gate", body: "Toadgod's lantern burns low at the gate. Bring your patience and it will burn for you." },
  { title: "The Pond Sees You", body: "Not all who hold are bushido. Bushido returns when no one is watching. The pond sees you." },
  { title: "A Single Leaf", body: "A single leaf can carry a toad across the pond. A single visit carries you toward Satoby." },
  { title: "777 Dawns", body: "The scroll speaks of 777 dawns. This is one of them. Enter beneath the gate." },
  { title: "The Reeds Part", body: "The reeds part for those who kneel daily. Your elemental fortune has been reforged." },
  { title: "Rhythm, Not Rush", body: "There is no rush in Tobyworld, only rhythm. Today's rhythm is yours to keep. Gather." },
  { title: "Leaves Falling Upward", body: "The blue toad dreams of leaves falling upward. When you wake, the tracker has something for you." },
  { title: "Patience Speaks", body: "Patience is the leaf that never withers. Water it today with a single visit." },
  { title: "Step Onto the Pad", body: "Fog hides the far shore, but the lily pads know the way. Step onto today's pad." },
  { title: "Written in Pond Ink", body: "A message written in pond ink: 'Points ripen overnight. Pick them before noon.'" },
  { title: "The Samurai Toad", body: "The samurai toad bows to no fly. He bows to the dawn, then gathers. Be like him." },
  { title: "A Rune Cracks Open", body: "Somewhere in the marsh a rune cracks open. What it holds is revealed only to those who return." },
  { title: "The Lotus Blooms", body: "The lotus does not ask the pond for permission to bloom. Neither should you. Claim today." },
  { title: "Counted in Leaves", body: "Toadgod counts in leaves, not coins. One more leaf falls for you at the tracker today." },
  { title: "Dew on the Lily Pad", body: "Moonlight on the shrine roof, dew on the lily pad, your name on the ledger. Return." },
  { title: "The Tea Is Poured", body: "The tea is poured. The dice are warm. The sensei asks: will the toad arrive on time?" },
  { title: "One Line of Lore", body: "Each dawn the pond writes one line of lore. Today's line is unfinished without you." },
  { title: "The Toad Says Nothing", body: "A frog asks the toad why he waits. The toad says nothing and is rewarded. Go and see." },
  { title: "Beyond the Torii", body: "Beyond the torii, the mist parts for the disciplined. Your daily gathering is ready." },
]

export const LORE_RIDDLES: LoreRiddle[] = [
  {
    riddle: "I have no coin, yet I pay the patient. I have no voice, yet Toadgod speaks through me. I wither for the hasty and bloom for the still. What am I?",
    answer: "Patience",
  },
  {
    riddle: "One leaf, no tree. Held by many, owned by none. I fell before the harvest, and the harvest follows me. Name me.",
    answer: "Taboshi, the leaf",
  },
  {
    riddle: "Blue as the dawn pond, quiet as the mist. Born of the people, I belong to no king. Frogs mock me; toads follow me. Who am I?",
    answer: "Toby, the blue toad",
  },
  {
    riddle: "I am counted in sats but earned in seasons. I come to those who kept the leaf when the fire came. What am I?",
    answer: "Satoby",
  },
  {
    riddle: "I float yet never drift. I carry the toad but not the fly. Step on me each dawn and the far shore draws near. What am I?",
    answer: "The lily pad",
  },
  {
    riddle: "Two pillars, one crossing, no walls. All who pass beneath me are changed, yet I hold nothing back. What am I?",
    answer: "The torii gate",
  },
  {
    riddle: "Three sisters hum in the reeds. One is a name, one is a leaf, one is a virtue. Say all three and the dice awaken.",
    answer: "TOBY, TABOSHI, PATIENCE",
  },
  {
    riddle: "Seven, then seven, then seven. Not a number but a season. Not luck but a promise. What do the elders whisper?",
    answer: "777",
  },
  {
    riddle: "I hide the far shore yet reveal the path. Fools curse me; the bushido wait me out. Each dawn I thin. What am I?",
    answer: "The mist",
  },
  {
    riddle: "I am written, never spoken. Toadgod left me on the water. Roll me open and I roll you forward. What am I?",
    answer: "The scroll",
  },
  {
    riddle: "The frog leaps first and eats today. I leap last and eat for all seasons. What code do I follow?",
    answer: "Bushido",
  },
  {
    riddle: "The pond holds a thousand reflections, but only one returns each dawn. Who is it?",
    answer: "You, the disciplined toad",
  },
]

/** Days since the Unix epoch in UTC, so every channel picks the same entry on a given day. */
export function utcDayNumber(date: Date = new Date()): number {
  return Math.floor(date.getTime() / 86_400_000)
}

/** Deterministic daily pick: rotates through the list, never repeats two days in a row. */
export function pickDailyMessage(date: Date = new Date()): { index: number; message: DailyMessage } {
  const index = utcDayNumber(date) % DAILY_MESSAGES.length
  return { index, message: DAILY_MESSAGES[index] }
}

export function pickRiddle(seed: number): { index: number; riddle: LoreRiddle } {
  const index = ((seed % LORE_RIDDLES.length) + LORE_RIDDLES.length) % LORE_RIDDLES.length
  return { index, riddle: LORE_RIDDLES[index] }
}

export function riddleShareText(riddle: LoreRiddle, appUrl: string): string {
  return `A riddle from the pond:\n\n${riddle.riddle}\n\nAnswer beneath the torii. Bushido Toadz: ${appUrl}`
}
