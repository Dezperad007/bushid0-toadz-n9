/** Sensible cap for JSON API bodies (chat history, claims, webhooks). No imports: tests load this file directly. */
export const MAX_JSON_BODY_BYTES = 256 * 1024

export function jsonBodyTooLarge(byteLength: number, declaredLength?: number | null): boolean {
  if (typeof declaredLength === "number" && Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) {
    return true
  }
  return byteLength > MAX_JSON_BODY_BYTES
}
