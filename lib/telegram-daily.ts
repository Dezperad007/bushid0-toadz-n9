/**
 * Daily notification -> community Telegram group (@bushidOtoadz) via the Bot API.
 * Pure builder + a small sender. The sender never throws: callers log and continue.
 */
import type { DailyMessage, LoreRiddle } from "@/lib/toby-lore"

export const DEFAULT_TELEGRAM_CHAT_ID = "-1004444354196"
/** Telegram caps photo captions at 1024 characters and messages at 4096. */
const CAPTION_LIMIT = 1024
const MESSAGE_LIMIT = 4096

export function escapeTelegramHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

export interface TelegramDailyPost {
  method: "sendPhoto" | "sendMessage"
  payload: Record<string, unknown>
}

export interface TelegramDailyInput {
  chatId: string
  message: DailyMessage
  riddle: LoreRiddle
  /** Absolute image URL for the riddle (or the app OG card). sendPhoto only for https URLs. */
  imageUrl?: string
  /** The same daily tap target the other channels use. */
  targetUrl: string
  /** Optional first line, e.g. to mark a test post. Plain text, escaped here. */
  preface?: string
}

function clipChars(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : chars.slice(0, max - 1).join("") + "…"
}

/** Builds the Bot API call. HTML parse mode; every dynamic string is escaped. The answer is never included. */
export function buildTelegramDailyPost(input: TelegramDailyInput): TelegramDailyPost {
  const e = escapeTelegramHtml
  const lines = [
    ...(input.preface ? [`<i>${e(input.preface)}</i>`, ""] : []),
    `<b>${e(input.message.title)}</b>`,
    e(input.message.body),
    "",
    `${e(input.riddle.emoji)} <b>${e(input.riddle.title)}</b> · a riddle from a pond`,
    `<i>${e(input.riddle.riddle)}</i>`,
  ]
  const usePhoto = typeof input.imageUrl === "string" && /^https:\/\//.test(input.imageUrl)
  // Escaped text only grows, so clip the joined HTML conservatively by dropping the riddle body if needed.
  let text = lines.join("\n")
  const limit = usePhoto ? CAPTION_LIMIT : MESSAGE_LIMIT
  if (Array.from(text).length > limit) text = clipChars(lines.slice(0, -1).join("\n"), limit)
  const reply_markup = { inline_keyboard: [[{ text: "⛩️ solve it beneath the torii", url: input.targetUrl }]] }
  return usePhoto
    ? { method: "sendPhoto", payload: { chat_id: input.chatId, photo: input.imageUrl, caption: text, parse_mode: "HTML", reply_markup } }
    : {
        method: "sendMessage",
        payload: { chat_id: input.chatId, text, parse_mode: "HTML", reply_markup, link_preview_options: { is_disabled: true } },
      }
}

export interface TelegramSendResult {
  ok: boolean
  messageId?: number
  method?: string
  error?: string
}

/** Sends the post. If sendPhoto fails (e.g. Telegram can't fetch the image), retries once as text. Never throws. */
export async function sendTelegramDailyPost(post: TelegramDailyPost, token: string | undefined): Promise<TelegramSendResult> {
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN not set" }
  const call = async (method: string, payload: Record<string, unknown>): Promise<TelegramSendResult> => {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      })
      const json: any = await res.json().catch(() => ({}))
      if (json?.ok) return { ok: true, messageId: json.result?.message_id, method }
      return { ok: false, method, error: `${res.status} ${String(json?.description ?? "").slice(0, 200)}` }
    } catch (err: any) {
      // Never echo the request URL: it contains the token.
      return { ok: false, method, error: err?.name === "TimeoutError" ? "timeout" : "request failed" }
    }
  }
  const first = await call(post.method, post.payload)
  if (first.ok || post.method !== "sendPhoto") return first
  const { photo: _photo, caption, ...rest } = post.payload as any
  const fallback = await call("sendMessage", { ...rest, text: caption, link_preview_options: { is_disabled: true } })
  return fallback.ok ? fallback : { ...fallback, error: `photo: ${first.error}; text: ${fallback.error}` }
}
