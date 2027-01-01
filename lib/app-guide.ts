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
    "- Tournament Cycles: seven sequential cycles per year, starting with Cycle 1. The leaderboard can show the current Cycle or All-Time. The top three share the Toad Hoard 50% / 30% / 20%. Start, weekly, and end notifications are shareable. Tournament Cycles are an app feature. They are not the market-cycle lore of fud, fomo, cope, and euphoria. If someone asks about \"Cycle 1\" or Tournament Cycles, answer from this guide, never from the-cycle market lore. Call the prize pool the Toad Hoard.\n" +
    "- Tournament Cycle schedule: each cycle lasts seven weeks (49 days), with a three-day break before the next cycle begins. Cycle 1 Gi runs from Dec 31, 2026, 7 PM ET (00:00 UTC Jan 1, 2027) to Feb 18, 2027, 7 PM ET (00:00 UTC Feb 19). Every toad starts each cycle from zero.\n" +
    "- Cycle 1 Gi prize: the Toad Hoard is $111.11, or more if fate wills it, split 50% / 30% / 20% among the top 3 on the Cycle leaderboard when the cycle ends.\n" +
    "- Cycle leaderboard weights (Cycle board only; All-Time points and claimable points are not weighted): Super Toby game points count 5x, share rewards count 0.5x, daily reveals count 0.25x, and other positive activity such as logins counts 1x. For Cycle standings, ranks, or the user\'s Cycle points, use getLeaderboard or getMyStats and read their cycleBoard field; the plain leaderboard rank is the All-Time board.\n"
  )
}
