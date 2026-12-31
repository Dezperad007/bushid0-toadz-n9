/**
 * Cycle notification posts for the community Telegram chat.
 * Pure builder plus the existing Bot API sender.
 */
import {
  cycleCastComposeUrl,
  cycleShareImagePath,
  cycleShareUrl,
  cycleXIntentUrl,
  type CycleNotificationCopy,
  type CycleShareArtVariant,
  type CycleShareEvent,
  type TournamentCycle,
} from "@/lib/tournament-cycles"
import {
  DEFAULT_TELEGRAM_CHAT_ID,
  escapeTelegramHtml,
  sendTelegramDailyPost,
  type TelegramDailyPost,
  type TelegramSendResult,
} from "@/lib/telegram-daily"

const CAPTION_LIMIT = 1024
const PRODUCTION_ORIGIN = "https://bushidotoadz.world"

export function cycleTelegramImageUrl(cycle: TournamentCycle, event: CycleShareEvent, art?: CycleShareArtVariant): string {
  const path = cycleShareImagePath(cycle.cycleNumber, event, art)
  if (path.startsWith("http")) return path
  return `${PRODUCTION_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`
}

export function buildTelegramCyclePost(opts: {
  cycle: TournamentCycle
  event: CycleShareEvent
  copy: CycleNotificationCopy
  art?: CycleShareArtVariant
  chatId?: string
}): TelegramDailyPost {
  const origin = PRODUCTION_ORIGIN
  const shareUrl = cycleShareUrl(opts.cycle.cycleNumber, opts.event, origin, opts.art)
  const imageUrl = cycleTelegramImageUrl(opts.cycle, opts.event, opts.art)
  const caption = `<b>${escapeTelegramHtml(opts.copy.title)}</b>\n\n${escapeTelegramHtml(opts.copy.body)}`
  const clipped = Array.from(caption).length <= CAPTION_LIMIT ? caption : Array.from(caption).slice(0, CAPTION_LIMIT).join("")
  return {
    method: "sendPhoto",
    payload: {
      chat_id: opts.chatId || process.env.TELEGRAM_CHAT_ID || DEFAULT_TELEGRAM_CHAT_ID,
      photo: imageUrl,
      caption: clipped,
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [
            { text: "Post on X", url: cycleXIntentUrl(opts.cycle.cycleNumber, opts.event, origin, opts.art, "full", opts.cycle) },
            { text: "Short post on X", url: cycleXIntentUrl(opts.cycle.cycleNumber, opts.event, origin, opts.art, "short", opts.cycle) },
          ],
          [
            { text: "Cast", url: cycleCastComposeUrl(opts.cycle.cycleNumber, opts.event, shareUrl, opts.cycle) },
            { text: "Share", url: shareUrl },
          ],
          [
            { text: `View ${opts.cycle.title || "Cycle"}`, url: `${origin}/leaderboard?tab=cycle` },
          ],
        ],
      },
    },
  }
}

export async function sendTelegramCyclePost(post: TelegramDailyPost, token = process.env.TELEGRAM_BOT_TOKEN): Promise<TelegramSendResult> {
  return sendTelegramDailyPost(post, token)
}
