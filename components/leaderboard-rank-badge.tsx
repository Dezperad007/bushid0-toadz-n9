export function LeaderboardRankBadge({
  rank,
  isSelf = false,
}: {
  rank: number
  isSelf?: boolean
}) {
  const podium =
    rank === 1
      ? "border-[#e0b23a] bg-[#e0b23a] text-[#001F3F]"
      : rank === 2
        ? "border-slate-200 bg-slate-200 text-[#001F3F]"
        : rank === 3
          ? "border-amber-600 bg-amber-700 text-[#fff1b8]"
          : "border-[#e0b23a]/30 bg-[#001126] text-sky-200"

  return (
    <div
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-sm font-bold tabular-nums ${
        isSelf ? "border-[#e0b23a] bg-[#e0b23a]/20 text-[#e0b23a]" : podium
      }`}
      aria-label={`Rank ${rank}`}
    >
      {rank}
    </div>
  )
}
