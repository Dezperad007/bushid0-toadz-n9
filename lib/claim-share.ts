import { formatTokenAmount, formatUsd, getTokenVisual } from "@/lib/token-visuals"

export const CLAIM_SHARE_BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

/** Public crawler path. Kept off /api/ so robots.txt Disallow: /api/ cannot hide the card. */
export const CLAIM_SHARE_IMAGE_PATH = "/share/claim/og"
/** Legacy path still used by already-shared links. */
export const CLAIM_SHARE_IMAGE_LEGACY_PATH = "/api/claim-image"

export type ClaimShareInput = {
  symbol?: string | null
  amount?: number | string | null
  usd?: number | string | null
}

export function parseClaimShare(input: ClaimShareInput) {
  const visual = getTokenVisual(input.symbol)
  const amount = Number.parseFloat(String(input.amount ?? "0")) || 0
  const usd = Number.parseFloat(String(input.usd ?? "0")) || 0
  // Keep the normalized symbol so passing a parsed claim back through another
  // share helper preserves the claimed token instead of defaulting to TOBY.
  return { symbol: visual.symbol, visual, amount, usd, hasClaim: amount > 0 }
}

function query(symbol: string, amount: number, usd: number) {
  const params = new URLSearchParams({
    symbol,
    amount: amount.toFixed(3),
    usd: usd.toFixed(3),
  })
  return params.toString()
}

export function claimShareUrl(input: ClaimShareInput, baseUrl = CLAIM_SHARE_BASE_URL) {
  const { visual, amount, usd } = parseClaimShare(input)
  return `${baseUrl.replace(/\/$/, "")}/share/claim?${query(visual.symbol, amount, usd)}`
}

export function claimShareImageUrl(input: ClaimShareInput, baseUrl = CLAIM_SHARE_BASE_URL) {
  const { visual, amount, usd, hasClaim } = parseClaimShare(input)
  const origin = baseUrl.replace(/\/$/, "")
  if (!hasClaim) return `${origin}/bushido-toadz-og.jpg`
  return `${origin}${CLAIM_SHARE_IMAGE_PATH}?${query(visual.symbol, amount, usd)}`
}

export function claimShareTitle(input: ClaimShareInput) {
  const { visual, amount, usd, hasClaim } = parseClaimShare(input)
  if (!hasClaim) return "Elemental claim · BushidØ Toadz"
  return `${formatTokenAmount(amount)} ${visual.displayName} claimed (${formatUsd(usd)})`
}

export function claimShareDescription(input: ClaimShareInput) {
  const { visual, hasClaim } = parseClaimShare(input)
  if (!hasClaim) {
    return "Earn points with your toads, then cast the elemental runes to claim TOBY, TABOSHI or PATIENCE on BushidØ Toadz."
  }
  return `${visual.tagline}. Claim your own elemental tokens on BushidØ Toadz.`
}

export function claimShareText(input: ClaimShareInput) {
  const { visual, amount, usd } = parseClaimShare(input)
  const mark =
    visual.symbol === "TOBY" ? "🟦" : visual.symbol === "PATIENCE" ? "🔺" : visual.symbol === "BUSHID0TOADZ7" ? "🌀" : "🍃"
  return `ᛟ the elemental runes have spoken.\n\n${mark} ${formatTokenAmount(amount)} ${visual.displayName} (${formatUsd(usd)}) gathered from the sacred pond 🍃\n\neasy to claim. difficult to own. ⛩️ cast yours, toadgang.`
}

export function claimShareImageAlt(input: ClaimShareInput) {
  const { visual, amount, usd, hasClaim } = parseClaimShare(input)
  if (!hasClaim) return "BushidØ Toadz elemental claim"
  return `${formatTokenAmount(amount)} ${visual.displayName} claimed (${formatUsd(usd)}) on BushidØ Toadz`
}
