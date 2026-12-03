/**
 * Official TOBY, TABOSHI and PATIENCE fills, taken from the most common body
 * pixels of public/tokens/toby.png, taboshi-leaf.png and patience-triangle.png
 * (commits 05b9051 and f6332df). Text class strings are complete literals so
 * Tailwind can see them.
 */
export const TOKEN_COLORS = {
  TOBY: "#4FB4FE",
  TABOSHI: "#B2E9B4",
  PATIENCE: "#FA2323",
} as const

export const TOKEN_TEXT_CLASS = {
  TOBY: "text-[#4FB4FE]",
  TABOSHI: "text-[#B2E9B4]",
  PATIENCE: "text-[#FA2323]",
} as const

export type OfficialTokenSymbol = keyof typeof TOKEN_COLORS
