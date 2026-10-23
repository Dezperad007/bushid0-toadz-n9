import type { Metadata } from "next"
import { LayoutOptionsGallery } from "@/components/layout-options/gallery"

export const metadata: Metadata = {
  title: "Home layout options · Bushido Toad Tracker",
  robots: { index: false, follow: false },
}

/**
 * Design-review page: three ways to break the home card into floating modules
 * over the background art. Not linked from navigation; delete once a direction is chosen.
 */
export default function LayoutOptionsPage() {
  return <LayoutOptionsGallery />
}
