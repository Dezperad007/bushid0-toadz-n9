"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { useAppWallet } from "@/components/wallet/app-wallet-provider"
import { WalletCorner } from "@/components/wallet/wallet-corner"
import { PageQuickNav } from "@/components/page-quick-nav"

const QUICK_NAV = new Set(["/game", "/vault", "/leaderboard"])

const HIDE_CHROME = new Set(["/admin", "/notifications"])

/**
 * Shared wallet chip (and a back control on sub-pages) so every route shows the
 * same signed-in account. Home keeps its own left-side community chips.
 */
export function AppChrome() {
  const pathname = usePathname() || "/"
  const wallet = useAppWallet()
  if (HIDE_CHROME.has(pathname) || pathname.startsWith("/admin")) return null

  const isHome = pathname === "/"
  const hideBack = isHome
  const showQuickNav = QUICK_NAV.has(pathname)
  const isOnBase = wallet.chainId === 8453 || wallet.chainId == null

  return (
    <>
      {!hideBack && (
        <div
          className="fixed z-[100] flex items-center"
          style={{
            top: "max(0.75rem, env(safe-area-inset-top))",
            left: "max(0.75rem, env(safe-area-inset-left))",
          }}
        >
          {showQuickNav ? (
            <PageQuickNav />
          ) : (
            <Link
              href="/"
              aria-label="Home"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-white/15 bg-[#001F3F]/80 px-3 text-xs text-white/85 backdrop-blur-md hover:border-white/30 hover:text-white"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">Home</span>
            </Link>
          )}
        </div>
      )}
      <WalletCorner
        address={wallet.address}
        walletName={wallet.walletName}
        isConnected={wallet.isConnected}
        isLoading={wallet.isLoading}
        isOnBase={isOnBase}
        onConnect={() => wallet.requestConnect()}
        onSwitch={() => wallet.requestSwitch()}
        onDisconnect={() => {
          void wallet.disconnectWallet()
        }}
      />
    </>
  )
}
