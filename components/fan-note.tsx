/** Tiny attribution line shown at the very bottom of a page. */
export function FanNote({ className = "" }: { className?: string }) {
  return (
    <p className={`mx-auto w-full pb-3 pt-6 text-center text-[9px] leading-none tracking-wide text-[#e0b23a]/60 ${className}`}>
      Community made app
    </p>
  )
}
