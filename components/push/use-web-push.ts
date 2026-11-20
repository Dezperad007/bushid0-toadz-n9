"use client"

import { useCallback, useEffect, useState } from "react"
import { disablePush, enablePush, getPushStatus, PUSH_CHANGED_EVENT, type PushStatus } from "@/lib/web-push-client"

/** Live Web Push status for the opt-in card and the menu toggle. `null` while detecting. */
export function useWebPush() {
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(() => {
    void getPushStatus().then(setStatus).catch(() => setStatus(null))
  }, [])

  useEffect(() => {
    refresh()
    window.addEventListener(PUSH_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(PUSH_CHANGED_EVENT, refresh)
  }, [refresh])

  const turnOn = useCallback(async () => {
    setBusy(true)
    try {
      return await enablePush()
    } catch (err) {
      console.warn("[web-push] enable failed:", err)
      return { ok: false, reason: "error" }
    } finally {
      setBusy(false)
      refresh()
    }
  }, [refresh])

  const turnOff = useCallback(async () => {
    setBusy(true)
    try {
      await disablePush()
    } finally {
      setBusy(false)
      refresh()
    }
  }, [refresh])

  return { status, busy, turnOn, turnOff }
}
