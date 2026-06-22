"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"

export default function ContextTestPage() {
  const [sdk, setSdk] = useState<any>(null)
  const [contextData, setContextData] = useState<any>(null)
  const [testResults, setTestResults] = useState<any>({})
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const runContextTests = async () => {
      const results: any = {
        timestamp: new Date().toISOString(),
        environment: {
          userAgent: navigator.userAgent,
          isInFrame: window.parent !== window,
          referrer: document.referrer,
          location: window.location.href,
        },
      }

      try {
        // Test 1: SDK Loading
        results.sdkTest = { status: "loading" }
        const { sdk } = await import("@farcaster/miniapp-sdk").catch(() => import("@farcaster/frame-sdk"))

        // Test 2: SDK Ready
        results.readyTest = { status: "calling" }
        await sdk.actions.ready({ disableNativeGestures: true })
        results.readyTest = { status: "success" }

        setSdk(sdk)
        results.sdkTest = { status: "success" }

        // Test 3: Context Availability
        results.contextTest = {
          hasContext: !!sdk.context,
          contextType: typeof sdk.context,
          contextKeys: sdk.context ? Object.keys(sdk.context) : [],
        }

        // Test 4: User Context
        if (sdk.context?.user) {
          results.userTest = {
            status: "found",
            fid: sdk.context.user.fid,
            username: sdk.context.user.username,
            displayName: sdk.context.user.displayName,
            pfpUrl: sdk.context.user.pfpUrl,
            hasVerifications: !!sdk.context.user.verifications,
          }
        } else {
          results.userTest = { status: "not_found" }
        }

        // Test 5: Cast Context
        if (sdk.context?.cast) {
          results.castTest = {
            status: "found",
            hash: sdk.context.cast.hash,
            authorFid: sdk.context.cast.author?.fid,
            text: sdk.context.cast.text?.slice(0, 50),
          }
        } else {
          results.castTest = { status: "not_found" }
        }

        // Test 6: Location Context
        if (sdk.context?.location) {
          results.locationTest = {
            status: "found",
            type: sdk.context.location.type,
            data: sdk.context.location,
          }
        } else {
          results.locationTest = { status: "not_found" }
        }

        setContextData(sdk.context)
      } catch (error) {
        results.error = {
          message: (error as Error).message,
          stack: (error as Error).stack,
        }
      }

      setTestResults(results)
      setIsLoading(false)
    }

    runContextTests()
  }, [])

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text)
    alert("Copied to clipboard!")
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "success":
      case "found":
        return "✅"
      case "loading":
      case "calling":
        return "⏳"
      case "not_found":
        return "❌"
      default:
        return "❓"
    }
  }

  return (
    <div className="min-h-screen bg-black text-white p-5">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-2xl font-bold mb-5">🧪 Farcaster Context Test</h1>

        {isLoading ? (
          <div className="text-center py-10">
            <div className="text-lg">Running context tests...</div>
            <div className="text-sm text-gray-400 mt-2">This may take a few seconds</div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Test Results Summary */}
            <div className="bg-gray-900 p-4 rounded-lg">
              <h2 className="text-lg font-semibold mb-3">Test Results Summary</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                <div>
                  {getStatusIcon(testResults.sdkTest?.status)} SDK Loading: {testResults.sdkTest?.status}
                </div>
                <div>
                  {getStatusIcon(testResults.readyTest?.status)} SDK Ready: {testResults.readyTest?.status}
                </div>
                <div>
                  {getStatusIcon(testResults.contextTest?.hasContext ? "found" : "not_found")} Context Available:{" "}
                  {testResults.contextTest?.hasContext ? "Yes" : "No"}
                </div>
                <div>
                  {getStatusIcon(testResults.userTest?.status)} User Context: {testResults.userTest?.status}
                </div>
                <div>
                  {getStatusIcon(testResults.castTest?.status)} Cast Context: {testResults.castTest?.status}
                </div>
                <div>
                  {getStatusIcon(testResults.locationTest?.status)} Location Context: {testResults.locationTest?.status}
                </div>
              </div>
            </div>

            {/* User Context Details */}
            {testResults.userTest?.status === "found" && (
              <div className="bg-green-900 p-4 rounded-lg">
                <h3 className="text-lg font-semibold mb-3">✅ User Context Found</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                  <div>FID: {testResults.userTest.fid}</div>
                  <div>Username: {testResults.userTest.username || "N/A"}</div>
                  <div>Display Name: {testResults.userTest.displayName || "N/A"}</div>
                  <div>Profile Image: {testResults.userTest.pfpUrl ? "Available" : "N/A"}</div>
                </div>
              </div>
            )}

            {/* Cast Context Details */}
            {testResults.castTest?.status === "found" && (
              <div className="bg-blue-900 p-4 rounded-lg">
                <h3 className="text-lg font-semibold mb-3">✅ Cast Context Found</h3>
                <div className="text-sm space-y-2">
                  <div>Cast Hash: {testResults.castTest.hash}</div>
                  <div>Author FID: {testResults.castTest.authorFid}</div>
                  <div>Text Preview: {testResults.castTest.text}...</div>
                </div>
              </div>
            )}

            {/* Environment Info */}
            <div className="bg-gray-900 p-4 rounded-lg">
              <h3 className="text-lg font-semibold mb-3">Environment Information</h3>
              <div className="text-sm space-y-2">
                <div>In Frame: {testResults.environment?.isInFrame ? "Yes" : "No"}</div>
                <div>Referrer: {testResults.environment?.referrer || "None"}</div>
                <div>User Agent: {testResults.environment?.userAgent?.slice(0, 100)}...</div>
              </div>
            </div>

            {/* Raw Context Data */}
            <div className="bg-gray-900 p-4 rounded-lg">
              <h3 className="text-lg font-semibold mb-3">Raw Context Data</h3>
              <pre className="text-xs overflow-auto bg-black p-3 rounded max-h-96">
                {JSON.stringify(contextData, null, 2)}
              </pre>
              <Button
                onClick={() => copyToClipboard(JSON.stringify(contextData, null, 2))}
                className="mt-2 bg-blue-600 hover:bg-blue-700 text-xs"
              >
                Copy Context Data
              </Button>
            </div>

            {/* Full Test Results */}
            <div className="bg-gray-900 p-4 rounded-lg">
              <h3 className="text-lg font-semibold mb-3">Complete Test Results</h3>
              <pre className="text-xs overflow-auto bg-black p-3 rounded max-h-96">
                {JSON.stringify(testResults, null, 2)}
              </pre>
              <Button
                onClick={() => copyToClipboard(JSON.stringify(testResults, null, 2))}
                className="mt-2 bg-green-600 hover:bg-green-700 text-xs"
              >
                Copy Test Results
              </Button>
            </div>

            {/* Navigation */}
            <div className="flex gap-3">
              <Button onClick={() => (window.location.href = "/")} className="bg-purple-600 hover:bg-purple-700">
                Back to Main App
              </Button>
              <Button onClick={() => window.location.reload()} className="bg-gray-600 hover:bg-gray-700">
                Rerun Tests
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
