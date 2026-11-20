// Per-token visual identity used by the claim reveal animation and the
// share-cast OG image. Keyed by the token symbols emitted by /api/auth/claim.
export type TokenVisual = {
  symbol: string
  displayName: string
  image: string
  /** Distinct reveal animation per token. */
  motion: "hop" | "sway" | "rotate" | "ascend"
  /** Core accent color (hex, used in both DOM and OG image). */
  accent: string
  /** Secondary accent for rings/particles. */
  accentSoft: string
  /** Radial glow behind the artwork. */
  glow: string
  /** Short flavor line shown under the token name. */
  tagline: string
  /** Particle glyphs that burst on reveal. */
  particles: string[]
  /**
   * How the artwork is framed. The source PNGs have opaque white backgrounds,
   * so they are presented inside a deliberate frame rather than floating:
   * "circle" = round medallion (icon art), "card" = rounded rect (full scene).
   */
  frame: "circle" | "card"
}

const VISUALS: Record<string, TokenVisual> = {
  TOBY: {
    symbol: "TOBY",
    displayName: "TOBY",
    image: "/tokens/toby.png",
    motion: "hop",
    accent: "#2f9bff",
    accentSoft: "#8fd0ff",
    glow: "rgba(47,155,255,0.55)",
    tagline: "The Blue Spirit leaps forth",
    particles: ["◆", "●", "◆", "●", "◆", "●"],
    frame: "circle",
  },
  TABOSHI: {
    symbol: "TABOSHI",
    displayName: "TABOSHI",
    image: "/tokens/taboshi-leaf.png",
    motion: "sway",
    accent: "#4fbf6a",
    accentSoft: "#a9e8b8",
    glow: "rgba(79,191,106,0.5)",
    tagline: "The Green Essence of growth",
    particles: ["❧", "❦", "❧", "❦", "❧", "❦"],
    frame: "circle",
  },
  PATIENCE: {
    symbol: "PATIENCE",
    displayName: "PATIENCE",
    image: "/tokens/patience-triangle.png",
    motion: "rotate",
    accent: "#e23b3b",
    accentSoft: "#ff9a9a",
    glow: "rgba(226,59,59,0.5)",
    tagline: "The impossible angle rewards the patient",
    particles: ["▲", "△", "▲", "△", "▲", "△"],
    frame: "circle",
  },
  BUSHID0TOADZ7: {
    symbol: "BUSHID0TOADZ7",
    displayName: "BUSHID0TOADZ7",
    image: "/tokens/bushid0toadz7.png",
    motion: "ascend",
    accent: "#e0b23a",
    accentSoft: "#ffe14d",
    glow: "rgba(224,178,58,0.5)",
    tagline: "The sacred sigil of the Toadz",
    particles: ["✿", "❁", "✿", "❁", "✿", "❁"],
    frame: "card",
  },
}

const FALLBACK: TokenVisual = VISUALS.TOBY

/** Resolve a token's visual identity, tolerant of casing and legacy aliases. */
export function getTokenVisual(symbol?: string | null): TokenVisual {
  if (!symbol) return FALLBACK
  const key = symbol.trim().toUpperCase()
  if (VISUALS[key]) return VISUALS[key]
  // Legacy/loose aliases (e.g. "BUSHIDOTOADZ", "BUSHID0TOADZ1111").
  if (key.replace(/[^A-Z0-9]/g, "").startsWith("BUSHID")) return VISUALS.BUSHID0TOADZ7
  return FALLBACK
}

/** Amount formatting shared by the modal, share text, and OG image. */
export function formatTokenAmount(amount: number): string {
  if (!Number.isFinite(amount)) return "0.000"
  return amount.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })
}

/** USD formatting to three decimals, e.g. "$0.170". */
export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "$0.000"
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`
}
