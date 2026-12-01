/**
 * Swap-screen advisory for Tobyworld assets. Turn it off by setting `active: false`.
 *
 * The words are copied character-for-character from lore_posts (rows 25 and 24, both
 * @toadgod1017 on 2026-10-29). The account is suspended on X, so they are shown as an
 * archived post with no link. Never edit the quoted text.
 * Pure module (no imports) so node tests can load it.
 */
export const TOBYWORLD_ADVISORY = {
  active: true,
  handle: "toadgod1017",
  label: "@toadgod1017 · archived post · Oct 29, 2026",
  date: "2026-10-29",
  posts: [
    {
      rowId: 25,
      postId: "2115894405903364491",
      text: "IMPORTANT: tg toby wallets/servers have been compromised.\nplease disconnect and revoke all until further notice.\ntg is/will seek a resolution. i need toadgang to band strong.",
    },
    {
      rowId: 24,
      postId: "2115899622925476046",
      text: "tg will ensure a rebuild / resolution will happen no matter what. pause any buying of tobyworld assets. do not give more liquidity to perpetrators. snapshots will be taken. https://t.co/ZpzcoGYDWC",
    },
  ],
  /** Exact excerpts shown before "Learn more". Each is a substring of a post above. */
  excerpts: ["IMPORTANT: tg toby wallets/servers have been compromised.", "pause any buying of tobyworld assets."],
} as const

/** TOBY, TABOSHI and PATIENCE on Base, matched by contract (never by ticker). */
export const TOBYWORLD_ASSET_ADDRESSES: Readonly<Record<string, string>> = {
  "0xb8d98a102b0079b69ffbc760c8d857a31653e56e": "TOBY",
  "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f": "TABOSHI",
  "0x6d96f18f00b815b2109a3766e79f6a7ad7785624": "PATIENCE",
}

export function isTobyworldAsset(address?: string | null): boolean {
  return !!address && address.toLowerCase() in TOBYWORLD_ASSET_ADDRESSES
}

/** Whether to show the advisory for a swap whose buy side is `buyAddress`. */
export function showTobyworldAdvisory(buyAddress?: string | null): boolean {
  return TOBYWORLD_ADVISORY.active && isTobyworldAsset(buyAddress)
}
