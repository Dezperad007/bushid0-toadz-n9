import { WebPushToggle } from "@/components/push/web-push-toggle"

/** Tiny attribution line shown at the very bottom of a page, with the quiet notifications toggle. */
export function FanNote({ className = "" }: { className?: string }) {
  return (
    <div className={`mx-auto w-full pb-3 pt-6 text-center ${className}`}>
      <WebPushToggle variant="footer" />
      <p className="text-[9px] leading-none tracking-wide text-[#e0b23a]/60">Community made app</p>
    </div>
  )
}
