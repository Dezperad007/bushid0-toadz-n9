import type { ReactNode } from "react"
import { Shippori_Mincho } from "next/font/google"

// Serif kanji to match the page's Cinzel/serif display type. Loaded here so the
// 金庫 breadcrumb renders on devices without a system Japanese font.
const kanji = Shippori_Mincho({
  weight: "500",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-kanji",
  preload: false,
})

export default function VaultLayout({ children }: { children: ReactNode }) {
  return <div className={kanji.variable}>{children}</div>
}
