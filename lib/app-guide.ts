/**
 * Current Bushido Toadz app guide for toad agent∅07.
 * Built from Super Toby rule lines so the agent stays in sync with /game.
 *
 * No imports: tests load this file directly. Callers pass GAME_PLAY_RULE_LINES.
 */

export function buildAppGuide(ruleLines: readonly string[]): string {
  const rules = ruleLines.map((line) => `- ${line}`).join("\n")
  return (
    "APP GUIDE (current Bushido Toadz features — answer from this, not from stale labels):\n" +
    "- Points labels: say \"All unclaimed points\" for claimable available points, and \"Today's game points\" for Super Toby points earned today versus the daily cap. Do not say \"Available Points\" or \"Game points today\".\n" +
    "- Super Toby scoring: a scored run awards 15 base points, plus 1 point per 1,000 score (max +40) and 1 point per 10 treasures (max +10), so one run can award at most 65 points. Daily limits: 150 game points, 16 scored runs per day, 8 scored runs per hour, and a 15 second minimum run.\n" +
    "- Super Toby play rules:\n" +
    rules +
    "\n- Unified wallet sign-in: the same connected wallet session works across /, /game, /vault, and /leaderboard. Switching wallets in the header updates those pages.\n" +
    "- Tournament Cycles: seven sequential cycles per year, starting with Cycle 1. The leaderboard can show the current Cycle or All-Time. The top three share the Toad Hoard 50% / 30% / 20%. Start, weekly, and end notifications are shareable. Tournament Cycles are an app feature. They are not the market-cycle lore of fud, fomo, cope, and euphoria. If someone asks about \"Cycle 1\" or Tournament Cycles, answer from this guide, never from the-cycle market lore. Call the prize pool the Toad Hoard.\n"
  )
}
