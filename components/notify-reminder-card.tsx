"use client"

/**
 * Gold-on-navy card asking a returning Farcaster user to turn on the daily
 * notifications (sdk.actions.addMiniApp). Shown at most once every 3 days;
 * "Later" and × both snooze it for 3 days.
 */
export function NotifyReminderCard({
  added,
  hint,
  busy,
  onEnable,
  onLater,
}: {
  /** True when the app is already added and only notifications are off. */
  added: boolean
  /** Show the "use the app menu" fallback line (host could not deliver a token). */
  hint: boolean
  busy?: boolean
  onEnable: () => void
  onLater: () => void
}) {
  return (
    <div
      role="region"
      aria-label="Daily notifications"
      className="relative z-[60] mx-auto my-2 w-[calc(100%-1.5rem)] max-w-md rounded-xl border border-[#e0b23a]/70 bg-[#001F3F]/95 px-4 py-3 text-left shadow-[0_0_18px_rgba(224,178,58,0.18)]"
    >
      <button
        type="button"
        aria-label="Dismiss for 3 days"
        onClick={onLater}
        className="absolute right-2 top-1.5 px-1 text-lg leading-none text-[#e0b23a]/80 hover:text-[#e0b23a]"
      >
        ×
      </button>
      <p className="pr-5 font-serif text-sm tracking-wide text-[#e0b23a]">🔺 hear the pond each morning</p>
      <p className="mt-1 text-xs leading-snug text-[#ffe9a8]/85">
        {added
          ? "One quiet note a day at 9 AM ET: a riddle and a word of lore. Patience is rewarded."
          : "Add BushidØ Toadz for one quiet note a day at 9 AM ET: a riddle and a word of lore."}
      </p>
      {hint && (
        <p className="mt-1.5 text-[11px] leading-snug text-[#ffe9a8]/70">
          If nothing opened, use the app menu (⋯) and turn notifications on for BushidØ Toadz.
        </p>
      )}
      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={onEnable}
          disabled={busy}
          className="rounded-lg bg-[#e0b23a] px-3 py-1.5 text-xs font-semibold text-[#001F3F] transition-colors hover:bg-[#f0c75a] disabled:opacity-60"
        >
          {added ? "Turn on notifications" : "Add & turn on"}
        </button>
        <button
          type="button"
          onClick={onLater}
          className="rounded-lg border border-[#e0b23a]/40 px-3 py-1.5 text-xs text-[#e0b23a] transition-colors hover:border-[#e0b23a]"
        >
          Later
        </button>
      </div>
    </div>
  )
}
