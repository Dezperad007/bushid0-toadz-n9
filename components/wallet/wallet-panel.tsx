"use client"

import { useCallback, useContext, useEffect, useState } from "react"
import { PrivyBridgeContext } from "@/lib/privy/react-context"
import { useFarcasterSDK } from "@/hooks/use-farcaster-sdk"
import { prepareSigner, toHexQuantity, waitForSwap } from "@/lib/wallet-tx"
import { appendBuilderAttribution } from "@/lib/builder-code"
import { WalletHome } from "./wallet-home"
import { WalletReceive } from "./wallet-receive"
import { WalletSend } from "./wallet-send"
import { WalletActivity } from "./wallet-activity"
import { WalletBackup } from "./wallet-backup"
import type { WalletScreen, WalletToken } from "./types"

const TIP_KEY = "toad_wallet_tip_dismissed"

/**
 * toad agent∅07 wallet: home, Receive, Send, Activity, Backup. Base only.
 * Sends and swaps are signed by the user's own wallet; this panel only builds the
 * unsigned transfer and shows the checks. Swaps go to the existing Trade tab.
 */
export function WalletPanel({ address, onSwap, onAsk }: { address: string; onSwap: () => void; onAsk: () => void }) {
  const bridge = useContext(PrivyBridgeContext)
  const { sdk } = useFarcasterSDK()
  const [screen, setScreen] = useState<WalletScreen>("home")
  const [tokens, setTokens] = useState<WalletToken[]>([])
  const [totalUSD, setTotalUSD] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showTip, setShowTip] = useState(false)

  useEffect(() => {
    try {
      setShowTip(localStorage.getItem(TIP_KEY) !== "1")
    } catch {}
  }, [])

  const load = useCallback(
    async (fresh = false) => {
      setLoading(true)
      setError(null)
      try {
        const r = await fetch(`/api/wallet/tokens?address=${address}${fresh ? "&fresh=1" : ""}`, { cache: "no-store" })
        const j = await r.json()
        if (j.error) throw new Error(j.error)
        setTokens(j.tokens ?? [])
        setTotalUSD(typeof j.totalUSD === "number" ? j.totalUSD : null)
      } catch (e: any) {
        setError(e?.message ?? "Couldn't read your balances right now.")
      } finally {
        setLoading(false)
      }
    },
    [address],
  )
  useEffect(() => {
    void load()
  }, [load])

  const sign = useCallback(
    async (tx: { to: string; data: string; value: string }) => {
      const provider = await prepareSigner(sdk, address)
      return provider.request({ method: "eth_sendTransaction", params: [{ from: address, to: tx.to, data: appendBuilderAttribution(tx.data), value: toHexQuantity(tx.value) }] })
    },
    [sdk, address],
  )

  const home = () => setScreen("home")

  return (
    <div
      className="h-full overflow-y-auto overscroll-contain px-4 pt-4"
      style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))", scrollPaddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))" }}
      data-wallet-screen={screen}
    >
      {screen === "home" && (
        <WalletHome
          address={address}
          walletName={bridge.enabled ? bridge.name : null}
          tokens={tokens}
          totalUSD={totalUSD}
          loading={loading}
          error={error}
          onRefresh={() => void load(true)}
          go={setScreen}
          onSwap={onSwap}
          onAsk={onAsk}
          showTip={showTip}
          onDismissTip={() => {
            setShowTip(false)
            try {
              localStorage.setItem(TIP_KEY, "1")
            } catch {}
          }}
        />
      )}
      {screen === "receive" && <WalletReceive address={address} onBack={home} />}
      {screen === "send" && <WalletSend address={address} tokens={tokens} onBack={home} sign={sign} waitFor={(h) => waitForSwap(h)} onSent={() => void load(true)} />}
      {screen === "activity" && <WalletActivity address={address} onBack={home} />}
      {screen === "backup" && (
        <WalletBackup canExportKey={bridge.enabled && bridge.canExportKey} walletName={bridge.enabled ? bridge.name : null} onExport={bridge.exportKey} onBack={home} />
      )}
    </div>
  )
}
