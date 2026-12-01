import { Droplet, Gamepad2 } from "lucide-react"
import type { SVGProps } from "react"

/**
 * Leaderboard stat icons: one gold line family (24px grid, 1.75 stroke, round caps)
 * so the custom toad sits next to lucide's controller and droplet without looking pasted in.
 */
export const LB_ICON_STROKE = 1.75

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

/** Minimal toad face: two raised eyes on a wide, low head with a soft smile. */
export function ToadIcon({ size = 16, strokeWidth = LB_ICON_STROKE, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <circle cx="7.5" cy="7.5" r="2.75" />
      <circle cx="16.5" cy="7.5" r="2.75" />
      <circle cx="7.5" cy="7.5" r="0.6" fill="currentColor" />
      <circle cx="16.5" cy="7.5" r="0.6" fill="currentColor" />
      <path d="M10.25 8.1c1.15-.35 2.35-.35 3.5 0" />
      <path d="M5.1 9.3C3.8 10.5 3 12.1 3 13.9 3 17.7 7 20 12 20s9-2.3 9-6.1c0-1.8-.8-3.4-2.1-4.6" />
      <path d="M8.75 14.75c2 1.2 4.5 1.2 6.5 0" />
    </svg>
  )
}

export function ControllerIcon({ size = 16, strokeWidth = LB_ICON_STROKE, ...props }: IconProps) {
  return <Gamepad2 size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" {...(props as any)} />
}

export function DropletIcon({ size = 16, strokeWidth = LB_ICON_STROKE, ...props }: IconProps) {
  return <Droplet size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" {...(props as any)} />
}
