/**
 * Sanitize client-sent chat messages before they reach the model.
 * Keeps only user/assistant roles and plain text parts so a caller cannot
 * forge system instructions or tool results.
 *
 * No imports: tests load this file directly.
 */

export const MAX_AGENT_MESSAGES = 24
export const MAX_AGENT_MESSAGE_CHARS = 4_000
export const MAX_AGENT_MESSAGES_IN_REQUEST = 48

export type SanitizedAgentPart = { type: "text"; text: string }
export type SanitizedAgentMessage = {
  id: string
  role: "user" | "assistant"
  parts: SanitizedAgentPart[]
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text
  return text.slice(0, max)
}

function textFromUnknownPart(part: unknown): string | null {
  if (!part || typeof part !== "object") return null
  const p = part as { type?: unknown; text?: unknown }
  if (p.type !== "text" || typeof p.text !== "string") return null
  return p.text
}

/**
 * Drop system/tool roles and non-text parts, cap length, and keep the most
 * recent turns. Returns an empty array when nothing usable remains.
 */
export function sanitizeAgentMessages(input: unknown): SanitizedAgentMessage[] {
  if (!Array.isArray(input)) return []
  const out: SanitizedAgentMessage[] = []
  const slice = input.slice(-MAX_AGENT_MESSAGES_IN_REQUEST)
  for (let i = 0; i < slice.length; i++) {
    const raw = slice[i]
    if (!raw || typeof raw !== "object") continue
    const msg = raw as { id?: unknown; role?: unknown; parts?: unknown; content?: unknown }
    if (msg.role !== "user" && msg.role !== "assistant") continue

    const texts: string[] = []
    if (Array.isArray(msg.parts)) {
      for (const part of msg.parts) {
        const text = textFromUnknownPart(part)
        if (text != null) texts.push(text)
      }
    } else if (typeof msg.content === "string") {
      texts.push(msg.content)
    }

    const joined = clip(texts.join(""), MAX_AGENT_MESSAGE_CHARS).trim()
    if (!joined) continue

    const id = typeof msg.id === "string" && msg.id.trim() ? msg.id.trim().slice(0, 128) : `msg-${out.length}`
    out.push({ id, role: msg.role, parts: [{ type: "text", text: joined }] })
  }
  return out.slice(-MAX_AGENT_MESSAGES)
}
