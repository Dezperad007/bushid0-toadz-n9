/**
 * Official source colors. Text class strings are complete literals so Tailwind
 * can see them.
 *
 * TOBY, TABOSHI, PATIENCE: most common body pixels of public/tokens/toby.png,
 * taboshi-leaf.png and patience-triangle.png (commits 05b9051 and f6332df).
 *
 * BASE: Base Blue, RGB 0 0 255 / #0000FF, from Base's brand color page
 * (https://brand.base.org/color, linked from https://base.org/brand) and the
 * official Square SVG in the brand kit, which fills with the CSS named color
 * `blue` (#0000FF):
 * https://github.com/base-org/brand-kit/blob/main/logo/TheSquare/Digital/Base_square_blue.svg
 *
 * ETH: ethereum.org does not publish a single official text color. The official
 * "ETH diamond (purple)" uses three fills (#8A92B2, #62688F, #454A75). The
 * typographic color of the official purple wordmark is #8891B1, which is the
 * value used here:
 * https://ethereum.org/assets/
 * https://ethereum.org/images/assets/svgs/ethereum-wordmark-purple.svg
 *
 * Contrast on navy #001F3F (WCAG 2.1): BASE #0000FF is 1.93:1 (fails AA
 * normal and large). ETH #8891B1 is 5.31:1 (passes AA normal). These exact
 * source colors are used anyway.
 */
export const TOKEN_COLORS = {
  TOBY: "#4FB4FE",
  TABOSHI: "#B2E9B4",
  PATIENCE: "#FA2323",
  ETH: "#8891B1",
  BASE: "#0000FF",
} as const

export const TOKEN_TEXT_CLASS = {
  TOBY: "text-[#4FB4FE]",
  TABOSHI: "text-[#B2E9B4]",
  PATIENCE: "text-[#FA2323]",
  ETH: "text-[#8891B1]",
  BASE: "text-[#0000FF]",
} as const

export type OfficialTokenSymbol = keyof typeof TOKEN_COLORS
