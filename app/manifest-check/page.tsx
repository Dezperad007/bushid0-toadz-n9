"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"

interface ManifestCheck {
  success: boolean
  timestamp: string
  baseUrl: string
  manifest: {
    url: string
    status: number
    ok: boolean
    error?: string
    data?: any
    validation: {
      hasAccountAssociation: boolean
      hasFrame: boolean
      hasRequiredFrameFields: boolean
      hasOptionalFields: boolean
      missingFields: string[]
    }
  }
  endpoints: Array<{
    endpoint: string
    status: number
    ok: boolean
    error?: string
  }>
  health: {
    manifestOk: boolean
    endpointsOk: boolean
    validationOk: boolean
    allGood: boolean
  }
  recommendations: string[]
}

export default function ManifestCheckPage() {
  const [checkResult, setCheckResult] = useState<ManifestCheck | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const runCheck = async () => {
    setIsLoading(true)
    setError(null)

    try {
      const response = await fetch("/api/manifest-check")
      const data = await response.json()

      if (data.success) {
        setCheckResult(data)
      } else {
        setError(data.error || "Unknown error occurred")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run manifest check")
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    runCheck()
  }, [])

  const getStatusColor = (ok: boolean) => (ok ? "text-green-400" : "text-red-400")
  const getStatusIcon = (ok: boolean) => (ok ? "✅" : "❌")

  return (
    <div className="min-h-screen bg-black text-white p-5">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-3xl font-bold">🔍 Manifest Health Check</h1>
          <div className="flex gap-3">
            <Button onClick={runCheck} disabled={isLoading} className="bg-blue-600 hover:bg-blue-700">
              {isLoading ? "🔄 Checking..." : "🔄 Refresh Check"}
            </Button>
            <Button onClick={() => (window.location.href = "/")} className="bg-gray-600 hover:bg-gray-700">
              ← Back to App
            </Button>
            <Button onClick={() => (window.location.href = "/hub-info")} className="bg-purple-600 hover:bg-purple-700">
              🏠 Hub Info
            </Button>
          </div>
        </div>

        {error && (
          <div className="bg-red-900 border border-red-500 rounded-lg p-4 mb-6">
            <h2 className="text-lg font-semibold text-red-300 mb-2">❌ Error</h2>
            <p className="text-red-200">{error}</p>
          </div>
        )}

        {checkResult && (
          <div className="space-y-6">
            {/* Overall Health */}
            <div
              className={`border-2 rounded-lg p-6 ${
                checkResult.health.allGood ? "bg-green-900 border-green-500" : "bg-red-900 border-red-500"
              }`}
            >
              <h2 className="text-2xl font-bold mb-4">{getStatusIcon(checkResult.health.allGood)} Overall Health</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div className={`p-3 rounded ${checkResult.health.manifestOk ? "bg-green-800" : "bg-red-800"}`}>
                  <div className="font-semibold">Manifest File</div>
                  <div className={getStatusColor(checkResult.health.manifestOk)}>
                    {getStatusIcon(checkResult.health.manifestOk)} {checkResult.health.manifestOk ? "OK" : "Issues"}
                  </div>
                </div>
                <div className={`p-3 rounded ${checkResult.health.endpointsOk ? "bg-green-800" : "bg-red-800"}`}>
                  <div className="font-semibold">Endpoints</div>
                  <div className={getStatusColor(checkResult.health.endpointsOk)}>
                    {getStatusIcon(checkResult.health.endpointsOk)} {checkResult.health.endpointsOk ? "OK" : "Issues"}
                  </div>
                </div>
                <div className={`p-3 rounded ${checkResult.health.validationOk ? "bg-green-800" : "bg-red-800"}`}>
                  <div className="font-semibold">Validation</div>
                  <div className={getStatusColor(checkResult.health.validationOk)}>
                    {getStatusIcon(checkResult.health.validationOk)} {checkResult.health.validationOk ? "OK" : "Issues"}
                  </div>
                </div>
              </div>

              {checkResult.recommendations.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2">📋 Recommendations:</h3>
                  <ul className="list-disc list-inside space-y-1">
                    {checkResult.recommendations.map((rec, index) => (
                      <li key={index} className="text-sm">
                        {rec}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Manifest Details */}
            <div className="bg-gray-900 border border-gray-700 rounded-lg p-6">
              <h2 className="text-xl font-bold mb-4">📄 Manifest File</h2>
              <div className="space-y-3">
                <div className="flex justify-between">
                  <span>URL:</span>
                  <a
                    href={checkResult.manifest.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-400 hover:text-blue-300 font-mono text-sm"
                  >
                    {checkResult.manifest.url}
                  </a>
                </div>
                <div className="flex justify-between">
                  <span>HTTP Status:</span>
                  <span className={`font-mono ${checkResult.manifest.ok ? "text-green-400" : "text-red-400"}`}>
                    {checkResult.manifest.status} {checkResult.manifest.ok ? "OK" : "ERROR"}
                  </span>
                </div>
                {checkResult.manifest.error && (
                  <div className="text-red-400">
                    <span className="font-semibold">Error:</span> {checkResult.manifest.error}
                  </div>
                )}

                {/* Validation Details */}
                <div className="mt-4">
                  <h3 className="font-semibold mb-2">Validation Results:</h3>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div className={getStatusColor(checkResult.manifest.validation.hasAccountAssociation)}>
                      {getStatusIcon(checkResult.manifest.validation.hasAccountAssociation)} Account Association
                    </div>
                    <div className={getStatusColor(checkResult.manifest.validation.hasFrame)}>
                      {getStatusIcon(checkResult.manifest.validation.hasFrame)} Frame Config
                    </div>
                    <div className={getStatusColor(checkResult.manifest.validation.hasRequiredFrameFields)}>
                      {getStatusIcon(checkResult.manifest.validation.hasRequiredFrameFields)} Required Fields
                    </div>
                    <div className={getStatusColor(checkResult.manifest.validation.hasOptionalFields)}>
                      {getStatusIcon(checkResult.manifest.validation.hasOptionalFields)} Optional Fields
                    </div>
                  </div>

                  {checkResult.manifest.validation.missingFields.length > 0 && (
                    <div className="mt-2 text-red-400">
                      <span className="font-semibold">Missing Fields:</span>{" "}
                      {checkResult.manifest.validation.missingFields.join(", ")}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Endpoints Status */}
            <div className="bg-gray-900 border border-gray-700 rounded-lg p-6">
              <h2 className="text-xl font-bold mb-4">🔗 Endpoints Status</h2>
              <div className="space-y-2">
                {checkResult.endpoints.map((endpoint, index) => (
                  <div key={index} className="flex justify-between items-center p-2 bg-gray-800 rounded">
                    <span className="font-mono text-sm">{endpoint.endpoint}</span>
                    <div className="flex items-center gap-2">
                      <span className={`font-mono text-sm ${endpoint.ok ? "text-green-400" : "text-red-400"}`}>
                        {endpoint.status}
                      </span>
                      <span className={getStatusColor(endpoint.ok)}>{getStatusIcon(endpoint.ok)}</span>
                    </div>
                    {endpoint.error && <span className="text-red-400 text-xs">{endpoint.error}</span>}
                  </div>
                ))}
              </div>
            </div>

            {/* Raw Manifest Data */}
            {checkResult.manifest.data && (
              <div className="bg-gray-900 border border-gray-700 rounded-lg p-6">
                <h2 className="text-xl font-bold mb-4">📋 Raw Manifest Data</h2>
                <pre className="text-xs overflow-auto bg-black p-4 rounded border">
                  {JSON.stringify(checkResult.manifest.data, null, 2)}
                </pre>
              </div>
            )}

            {/* Timestamp */}
            <div className="text-center text-gray-500 text-sm">
              Last checked: {new Date(checkResult.timestamp).toLocaleString()}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
