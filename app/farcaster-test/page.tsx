"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"

export default function FarcasterTestPage() {
  const [testResults, setTestResults] = useState<any>({})
  const [isRunning, setIsRunning] = useState(false)
  const [currentTest, setCurrentTest] = useState("")

  const runFarcasterTests = async () => {
    setIsRunning(true)
    const results: any = {
      timestamp: new Date().toISOString(),
      environment: {},
      sdk: {},
      context: {},
      capabilities: {},
      errors: [],
    }

    try {
      // Test 1: Environment Detection
      setCurrentTest("Testing environment...")
      results.environment = {
        userAgent: navigator.userAgent,
        referrer: document.referrer,
        isInFrame: window.parent !== window,
        location: window.location.href,
        isFarcasterUA: navigator.userAgent.includes("Farcaster"),
        isFarcasterReferrer: document.referrer.includes("farcaster") || document.referrer.includes("warpcast"),
        windowFeatures: {
          hasParent: window.parent !== window,
          hasOpener: !!window.opener,
          isSecureContext: window.isSecureContext,
        },
      }

      // Test 2: SDK Import
      setCurrentTest("Testing SDK import...")
      let sdk
      try {
        const module = await Promise.race([
          import("@farcaster/miniapp-sdk").catch(() => import("@farcaster/frame-sdk")),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Import timeout")), 10000)),
        ])
        sdk = (module as any).sdk
        results.sdk.importSuccess = true
        results.sdk.sdkAvailable = !!sdk
      } catch (error) {
        results.sdk.importSuccess = false
        results.sdk.importError = error instanceof Error ? error.message : "Unknown error"
        results.errors.push(`SDK Import: ${results.sdk.importError}`)
      }

      if (sdk) {
        // Test 3: SDK Ready
        setCurrentTest("Testing SDK ready...")
        try {
          await Promise.race([
            sdk.actions.ready({ disableNativeGestures: true }),
            new Promise((_, reject) => setTimeout(() => reject(new Error("Ready timeout")), 20000)),
          ])
          results.sdk.readySuccess = true
        } catch (error) {
          results.sdk.readySuccess = false
          results.sdk.readyError = error instanceof Error ? error.message : "Unknown error"
          results.errors.push(`SDK Ready: ${results.sdk.readyError}`)
        }

        // Test 4: Context Access
        setCurrentTest("Testing context access...")
        try {
          const context = sdk.context
          results.context = {
            hasContext: !!context,
            contextType: typeof context,
            user: context?.user
              ? {
                  fid: context.user.fid,
                  username: context.user.username,
                  displayName: context.user.displayName,
                  hasPfp: !!context.user.pfpUrl,
                }
              : null,
            client: context?.client
              ? {
                  clientFid: context.client.clientFid,
                  added: context.client.added,
                  hasSafeArea: !!context.client.safeAreaInsets,
                  hasNotifications: !!context.client.notificationDetails,
                }
              : null,
            location: context?.location
              ? {
                  type: context.location.type,
                  hasData: Object.keys(context.location).length > 1,
                }
              : null,
          }
        } catch (error) {
          results.context.error = error instanceof Error ? error.message : "Unknown error"
          results.errors.push(`Context: ${results.context.error}`)
        }

        // Test 5: Capabilities
        setCurrentTest("Testing capabilities...")
        try {
          const capabilities = await Promise.race([
            sdk.getCapabilities(),
            new Promise((_, reject) => setTimeout(() => reject(new Error("Capabilities timeout")), 5000)),
          ])
          results.capabilities = {
            available: capabilities || [],
            count: capabilities ? capabilities.length : 0,
            hasHaptics: capabilities ? capabilities.includes("haptics.impactOccurred") : false,
            hasAddMiniApp: capabilities ? capabilities.includes("actions.addMiniApp") : false,
          }
        } catch (error) {
          results.capabilities.error = error instanceof Error ? error.message : "Unknown error"
          results.errors.push(`Capabilities: ${results.capabilities.error}`)
        }

        // Test 6: Basic SDK Functions
        setCurrentTest("Testing SDK functions...")
        results.functions = {}

        // Test haptics (if available)
        if (results.capabilities.hasHaptics) {
          try {
            await sdk.haptics.impactOccurred("light")
            results.functions.haptics = "success"
          } catch (error) {
            results.functions.haptics = error instanceof Error ? error.message : "failed"
          }
        }
      }

      // Test 7: API Connectivity
      setCurrentTest("Testing API connectivity...")
      try {
        const response = await fetch("/api/user", {
          headers: {
            authorization: "Bearer test-token",
          },
        })
        results.api = {
          userEndpoint: response.ok,
          status: response.status,
        }
      } catch (error) {
        results.api = {
          userEndpoint: false,
          error: error instanceof Error ? error.message : "Unknown error",
        }
        results.errors.push(`API: ${results.api.error}`)
      }

      setTestResults(results)
    } catch (error) {
      results.errors.push(`General: ${error instanceof Error ? error.message : "Unknown error"}`)
      setTestResults(results)
    } finally {
      setIsRunning(false)
      setCurrentTest("")
    }
  }

  const copyResults = () => {
    navigator.clipboard.writeText(JSON.stringify(testResults, null, 2))
    alert("Test results copied to clipboard!")
  }

  const getStatusIcon = (success: boolean | undefined) => {
    if (success === undefined) return "⏳"
    return success ? "✅" : "❌"
  }

  return (
    <div className="min-h-screen bg-black text-white p-5">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-2xl font-bold mb-5">🧪 Farcaster Environment Test</h1>

        <div className="mb-5">
          <Button
            onClick={runFarcasterTests}
            disabled={isRunning}
            className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600"
          >
            {isRunning ? "Running Tests..." : "Run Farcaster Tests"}
          </Button>

          {isRunning && currentTest && (
            <div className="mt-3 text-sm text-yellow-400">
              <div className="animate-pulse">🔄 {currentTest}</div>
            </div>
          )}
        </div>

        {Object.keys(testResults).length > 0 && (
          <div className="space-y-6">
            {/* Test Summary */}
            <div className="bg-gray-900 p-4 rounded-lg">
              <h2 className="text-lg font-semibold mb-3">Test Summary</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                <div>
                  {getStatusIcon(
                    testResults.environment?.isFarcasterUA || testResults.environment?.isFarcasterReferrer,
                  )}{" "}
                  Farcaster Environment
                </div>
                <div>{getStatusIcon(testResults.sdk?.importSuccess)} SDK Import</div>
                <div>{getStatusIcon(testResults.sdk?.readySuccess)} SDK Ready</div>
                <div>{getStatusIcon(testResults.context?.hasContext)} Context Available</div>
                <div>{getStatusIcon(testResults.context?.user !== null)} User Context</div>
                <div>{getStatusIcon(testResults.capabilities?.count > 0)} Capabilities</div>
              </div>

              {testResults.errors && testResults.errors.length > 0 && (
                <div className="mt-4 p-3 bg-red-900 rounded">
                  <div className="font-semibold text-red-300 mb-2">Errors ({testResults.errors.length}):</div>
                  {testResults.errors.map((error: string, index: number) => (
                    <div key={index} className="text-sm text-red-200">
                      • {error}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Environment Details */}
            <div className="bg-gray-900 p-4 rounded-lg">
              <h3 className="text-lg font-semibold mb-3">Environment Details</h3>
              <div className="text-sm space-y-2">
                <div>
                  <strong>User Agent:</strong> {testResults.environment?.userAgent?.slice(0, 100)}...
                </div>
                <div>
                  <strong>Referrer:</strong> {testResults.environment?.referrer || "None"}
                </div>
                <div>
                  <strong>In Frame:</strong> {testResults.environment?.isInFrame ? "Yes" : "No"}
                </div>
                <div>
                  <strong>Farcaster Indicators:</strong>
                  <ul className="ml-4 mt-1">
                    <li>UA Contains "Farcaster": {testResults.environment?.isFarcasterUA ? "Yes" : "No"}</li>
                    <li>
                      Referrer Contains Farcaster/Warpcast:{" "}
                      {testResults.environment?.isFarcasterReferrer ? "Yes" : "No"}
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            {/* SDK Status */}
            {testResults.sdk && (
              <div className="bg-gray-900 p-4 rounded-lg">
                <h3 className="text-lg font-semibold mb-3">SDK Status</h3>
                <div className="text-sm space-y-2">
                  <div>Import Success: {testResults.sdk.importSuccess ? "✅ Yes" : "❌ No"}</div>
                  {testResults.sdk.importError && <div>Import Error: {testResults.sdk.importError}</div>}
                  <div>Ready Success: {testResults.sdk.readySuccess ? "✅ Yes" : "❌ No"}</div>
                  {testResults.sdk.readyError && <div>Ready Error: {testResults.sdk.readyError}</div>}
                </div>
              </div>
            )}

            {/* Context Information */}
            {testResults.context && (
              <div className="bg-gray-900 p-4 rounded-lg">
                <h3 className="text-lg font-semibold mb-3">Context Information</h3>
                <div className="text-sm space-y-2">
                  <div>Has Context: {testResults.context.hasContext ? "✅ Yes" : "❌ No"}</div>
                  {testResults.context.user && (
                    <div>
                      <strong>User:</strong>
                      <ul className="ml-4 mt-1">
                        <li>FID: {testResults.context.user.fid}</li>
                        <li>Username: {testResults.context.user.username || "N/A"}</li>
                        <li>Display Name: {testResults.context.user.displayName || "N/A"}</li>
                        <li>Has Profile Image: {testResults.context.user.hasPfp ? "Yes" : "No"}</li>
                      </ul>
                    </div>
                  )}
                  {testResults.context.client && (
                    <div>
                      <strong>Client:</strong>
                      <ul className="ml-4 mt-1">
                        <li>Client FID: {testResults.context.client.clientFid}</li>
                        <li>App Added: {testResults.context.client.added ? "Yes" : "No"}</li>
                        <li>Has Safe Area: {testResults.context.client.hasSafeArea ? "Yes" : "No"}</li>
                        <li>Has Notifications: {testResults.context.client.hasNotifications ? "Yes" : "No"}</li>
                      </ul>
                    </div>
                  )}
                  {testResults.context.location && (
                    <div>
                      <strong>Location:</strong> {testResults.context.location.type}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Capabilities */}
            {testResults.capabilities && (
              <div className="bg-gray-900 p-4 rounded-lg">
                <h3 className="text-lg font-semibold mb-3">Capabilities ({testResults.capabilities.count || 0})</h3>
                <div className="text-sm space-y-2">
                  <div>Has Haptics: {testResults.capabilities.hasHaptics ? "✅ Yes" : "❌ No"}</div>
                  <div>Has Add Mini App: {testResults.capabilities.hasAddMiniApp ? "✅ Yes" : "❌ No"}</div>
                  {testResults.capabilities.available && testResults.capabilities.available.length > 0 && (
                    <div>
                      <strong>Available:</strong>
                      <div className="ml-4 mt-1 max-h-32 overflow-y-auto text-xs">
                        {testResults.capabilities.available.join(", ")}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Raw Results */}
            <div className="bg-gray-900 p-4 rounded-lg">
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-lg font-semibold">Raw Test Results</h3>
                <Button onClick={copyResults} className="bg-green-600 hover:bg-green-700 text-xs">
                  Copy Results
                </Button>
              </div>
              <pre className="text-xs overflow-auto bg-black p-3 rounded max-h-96">
                {JSON.stringify(testResults, null, 2)}
              </pre>
            </div>

            {/* Navigation */}
            <div className="flex gap-3">
              <Button onClick={() => (window.location.href = "/")} className="bg-purple-600 hover:bg-purple-700">
                Back to Main App
              </Button>
              <Button onClick={() => window.location.reload()} className="bg-gray-600 hover:bg-gray-700">
                Refresh Page
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
