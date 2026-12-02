# Riddle art gaps (no images generated)

There are 45 riddles in `lib/toby-lore.ts`. 28 have their own file under
`public/riddles/`. 7 reuse a related existing still. 10 fall back to
`/bushido-toadz-og.jpg`. This branch does not generate art.

## Reuses (own card, borrowed still)

These work, but the scene is shared. Prefer a dedicated still when one
is painted, matching the 1200×800 (3:2) size used by the others and
`fc:miniapp` embeds.

| Riddle id           | Currently reuses              |
| ------------------- | ----------------------------- |
| `sacred-pond`       | `the-disciplined-toad.jpg`    |
| `hush-before-dawn`  | `the-mist.jpg`                |
| `toad-lore`         | `the-scroll.jpg`              |
| `the-prophecy`      | `the-scroll.jpg`              |
| `tobyworld-wakes`   | `torii-gate.jpg`              |
| `the-stone`         | `seven-sevens.jpg`            |
| `toadgod`           | `satoby.jpg`                  |

## No art (OG fallback)

These 10 should be first in the queue because they currently show the
generic app card when shared:

- `patience`
- `taboshi-leaf`
- `blue-toad`
- `lily-pad`
- `bushido-code`
- `fallen-frogs`
- `the-kiribako`
- `lore-land`
- `leaf-and-key`
- `small-gift`

## Proposed approach (when the owner wants art)

1. Commission or hand-composite one 1200×800 still per missing id,
   in the same gold/navy, mist, and leaf language as the official
   home still. Do not run a full-image gen that rediscovers the
   palette; base each new card on a lossless official still and
   paint only the riddle's subject (same rule as the home-art
   composites).
2. Drop the file at `public/riddles/<id>.jpg` (and a sibling webp
   if the set moves that way).
3. Add `"<id>": "<id>.jpg"` to `RIDDLE_IMAGE_FILES` in
   `lib/toby-lore.ts`. For the 7 reuses, replace the borrowed
   filename with the new one.
4. Reuse is acceptable only when two riddles truly share a scene;
   `the-scroll.jpg` covering both `toad-lore` and `the-prophecy`
   is the one to split first.
5. Do not use the OG card as a long-term stand-in. Keep
   `RIDDLE_FALLBACK_IMAGE` for unknown future ids only.
