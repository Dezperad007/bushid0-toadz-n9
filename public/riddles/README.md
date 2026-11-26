Riddle share art. Each file is 1200x800 (3:2, required by fc:miniapp embeds), JPG or PNG, ideally < 500 KB.
1. Drop `<riddle-id>.jpg` (or .png) here.
2. Register it in `RIDDLE_IMAGE_FILES` in `lib/toby-lore.ts`, e.g. `"patience": "patience.jpg"`.
3. Check: `node scripts/check-riddle-embeds.mjs [http://localhost:3000]`.
Unregistered riddles fall back to `/bushido-toadz-og.jpg`.
Have art: satoby, the-disciplined-toad, the-scroll, seven-sevens, torii-gate, the-mist, the-epochs, fixed-supply, toads-not-frogs, genjitsu, sat0, the-cycle, rune-nebula, e3-evolution, access, e2-expansion, natty-launch, satoshi, one-point-four-two, seeds-of-glory, sacred-numbers, the-airdrop, the-genesis-forge, frail-hands, renounced-and-burned, roots-split-stone, wall-of-worry, three-sisters
Reuse existing art (mapped in RIDDLE_IMAGE_FILES): sacred-pond, hush-before-dawn, toad-lore, the-prophecy, tobyworld-wakes, the-stone, toadgod
Still need art: patience, taboshi-leaf, blue-toad, lily-pad, bushido-code, plus the other newer riddles on the OG fallback
