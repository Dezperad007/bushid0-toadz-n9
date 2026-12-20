import type { Metadata } from "next"
import type { ReactNode } from "react"

export const metadata: Metadata = {
  title: "SuperToby Adventure · BushidØ Toadz",
  description: "Play Super Toby, save finished runs, and earn leaderboard points that can be claimed as drips.",
}

export default function GameLayout({ children }: { children: ReactNode }) {
  return children
}
