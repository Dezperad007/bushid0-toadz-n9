/** Small, quiet attribution line: this app reads Tobyworld assets but is not made by or affiliated with Tobyworld. */
export function FanNote({ className = "" }: { className?: string }) {
  return (
    <p className={`text-[11px] leading-snug tracking-wide text-[#e0b23a]/80 ${className}`}>
      Independent fan-made app · not affiliated with Tobyworld
    </p>
  )
}
