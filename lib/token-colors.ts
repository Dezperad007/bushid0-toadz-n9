/**
 * Official source colors. Text class strings are complete literals so Tailwind
 * can see them.
 *
 * TOBY, TABOSHI, PATIENCE: most common body pixels of public/tokens/toby.png,
 * taboshi-leaf.png and patience-triangle.png (commits 05b9051 and f6332df).
 *
 * BASE: #4684FF, Base's dark-mode brand blue (`blue-50` / the `brand` semantic
 * token in dark theme) from the Base Design System color page:
 * https://bds.base.org/docs/foundations/color
 * The core brand Blue remains #0000FF (https://brand.base.org/color); on dark
 * backgrounds Base itself switches brand text to #4684FF because #0000FF fails
 * contrast. Contrast of #4684FF on navy #001F3F is 4.74:1 (passes AA normal).
 *
 * ETH: ethereum.org does not publish a single official text color. The official
 * "ETH diamond (purple)" uses three fills (#8A92B2, #62688F, #454A75). The
 * typographic color of the official purple wordmark is #8891B1, which is the
 * value used here:
 * https://ethereum.org/assets/
 * https://ethereum.org/images/assets/svgs/ethereum-wordmark-purple.svg
 *
 * Contrast on navy #001F3F (WCAG 2.1): ETH #8891B1 is 5.31:1 (passes AA
 * normal).
 */
export const TOKEN_COLORS = {
  TOBY: "#4FB4FE",
  TABOSHI: "#B2E9B4",
  PATIENCE: "#FA2323",
  ETH: "#8891B1",
  BASE: "#4684FF",
} as const

export const TOKEN_TEXT_CLASS = {
  TOBY: "text-[#4FB4FE]",
  TABOSHI: "text-[#B2E9B4]",
  PATIENCE: "text-[#FA2323]",
  ETH: "text-[#8891B1]",
  BASE: "text-[#4684FF]",
} as const

export type OfficialTokenSymbol = keyof typeof TOKEN_COLORS
