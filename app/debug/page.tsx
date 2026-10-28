"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"

export default function DebugPage() {
  const [debugInfo, setDebugInfo] = useState<any>({})
  const [sdk, setSdk] = useState<any>(null)

  useEffect(() => {
    const loadDebugInfo = async () => {
      const info: any = {
        userAgent: typeof window !== "undefined" ? window.navigator.userAgent : "N/A",
        isInFrame: typeof window !== "undefined" && window.parent !== window,
        windowLocation: typeof window !== "undefined" ? window.location.href : "N/A",
        referrer: typeof document !== "undefined" ? document.referrer : "N/A",
        timestamp: new Date().toISOString(),
      }

      try {
        const { sdk } = await import("@farcaster/miniapp-sdk").catch(() => import("@farcaster/frame-sdk"))
        await sdk.actions.ready()
        setSdk(sdk)

        info.sdkLoaded = true
        info.context = sdk.context
        info.contextKeys = Object.keys(sdk.context || {})
      } catch (error) {
        info.sdkLoaded = false
        info.sdkError = error instanceof Error ? error.message : "Unknown error"
      }

      setDebugInfo(info)
    }

    loadDebugInfo()
  }, [])

  return (
    <div className="min-h-screen bg-black text-white p-5">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-2xl font-bold mb-5">Farcaster Mini App Debug Info</h1>

        <div className="bg-gray-900 p-4 rounded-lg mb-5">
          <h2 className="text-lg font-semibold mb-3">Environment Information</h2>
          <pre className="text-sm overflow-auto">{JSON.stringify(debugInfo, null, 2)}</pre>
        </div>

        <div className="space-y-3">
          <Button onClick={() => (window.location.href = "/")} className="bg-blue-600 hover:bg-blue-700">
            Back to Main App
          </Button>

          <Button
            onClick={() => setDebugInfo({ ...debugInfo, refreshed: new Date().toISOString() })}
            className="bg-green-600 hover:bg-green-700"
          >
            Refresh Debug Info
          </Button>
        </div>
      </div>
    </div>
  )
}
