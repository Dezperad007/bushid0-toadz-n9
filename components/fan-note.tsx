import Link from "next/link"
import { WebPushToggle } from "@/components/push/web-push-toggle"

/** Tiny attribution line shown at the very bottom of a page, with the quiet notifications toggle. */
export function FanNote({ className = "" }: { className?: string }) {
  return (
    <div className={`mx-auto w-full pb-3 pt-6 text-center ${className}`}>
      <WebPushToggle variant="footer" />
      <p className="text-[9px] leading-none tracking-wide text-[#e0b23a]/60">
        Community made app{" "}
        <a
          href="https://x.com/Bushid0toadz7"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#e0b23a]/80 underline decoration-[#e0b23a]/40 underline-offset-2 hover:text-[#e0b23a]"
        >
          @Bushid0toadz7
        </a>{" "}
        <span aria-hidden="true">·</span>{" "}
        <Link href="/privacy" className="text-[#e0b23a]/60 hover:text-[#e0b23a]/90">
          privacy
        </Link>{" "}
        <span aria-hidden="true">·</span>{" "}
        <Link href="/terms" className="text-[#e0b23a]/60 hover:text-[#e0b23a]/90">
          terms
        </Link>
      </p>
    </div>
  )
}
