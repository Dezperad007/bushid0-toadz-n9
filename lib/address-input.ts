/** Strict 0x + 40 hex check for addresses that get placed into upstream URLs. */
export function isEthAddressInput(value: unknown): value is string {
  return typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value)
}

/** Escape `\`, `%`, and `_` so a caller cannot widen a PostgREST `ilike`. */
export function escapeIlikeExact(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")
}
