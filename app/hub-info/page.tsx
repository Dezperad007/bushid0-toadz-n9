"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"

interface HubInfo {
  success: boolean
  timestamp: string
  hubServer: string
  info: {
    version: string
    isSyncing: boolean
    nickname: string
    rootHash: string
    dbStats?: {
      numMessages: number
      numFidEvents: number
      numFnameEvents: number
    }
    peerId: string
    hubOperatorFid: number
  }
  computed: {
    isHealthy: boolean
    totalMessages: number
    totalUsers: number
    totalUsernames: number
    syncStatus: string
    versionInfo: string
    operatorFid: number
  }
}

export default function HubInfoPage() {
  const [hubInfo, setHubInfo] = useState<HubInfo | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [includeDbStats, setIncludeDbStats] = useState(true)

  const fetchHubInfo = async () => {
    setIsLoading(true)
    setError(null)

    try {
      const url = `/api/hub-info${includeDbStats ? "?dbstats=1" : ""}`
      const response = await fetch(url)
      const data = await response.json()

      if (data.success) {
        setHubInfo(data)
      } else {
        setError(data.error || "Failed to fetch hub info")
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error occurred")
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchHubInfo()
  }, [includeDbStats])

  const formatNumber = (num: number) => {
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`
    return num.toLocaleString()
  }

  const getHealthColor = (isHealthy: boolean) => (isHealthy ? "text-green-400" : "text-red-400")
  const getHealthIcon = (isHealthy: boolean) => (isHealthy ? "✅" : "⚠️")

  return (
    <div className="min-h-screen bg-black text-white p-5">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-3xl font-bold">🏠 Farcaster Hub Info</h1>
          <div className="flex gap-3">
            <Button onClick={fetchHubInfo} disabled={isLoading} className="bg-blue-600 hover:bg-blue-700">
              {isLoading ? "🔄 Loading..." : "🔄 Refresh"}
            </Button>
            <Button onClick={() => (window.location.href = "/")} className="bg-gray-600 hover:bg-gray-700">
              ← Back to App
            </Button>
          </div>
        </div>

        {/* DB Stats Toggle */}
        <div className="mb-6 flex items-center gap-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeDbStats}
              onChange={(e) => setIncludeDbStats(e.target.checked)}
              className="w-4 h-4"
            />
            <span>Include Database Statistics</span>
          </label>
        </div>

        {error && (
          <div className="bg-red-900 border border-red-500 rounded-lg p-4 mb-6">
            <h2 className="text-lg font-semibold text-red-300 mb-2">❌ Error</h2>
            <p className="text-red-200">{error}</p>
          </div>
        )}

        {hubInfo && (
          <div className="space-y-6">
            {/* Hub Health Overview */}
            <div
              className={`border-2 rounded-lg p-6 ${
                hubInfo.computed.isHealthy ? "bg-green-900 border-green-500" : "bg-yellow-900 border-yellow-500"
              }`}
            >
              <h2 className="text-2xl font-bold mb-4">{getHealthIcon(hubInfo.computed.isHealthy)} Hub Health Status</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 bg-gray-800 rounded-lg">
                  <div className="text-sm text-gray-400">Hub Name</div>
                  <div className="text-xl font-bold">{hubInfo.info.nickname}</div>
                </div>
                <div className="p-4 bg-gray-800 rounded-lg">
                  <div className="text-sm text-gray-400">Version</div>
                  <div className="text-xl font-bold">{hubInfo.computed.versionInfo}</div>
                </div>
                <div className="p-4 bg-gray-800 rounded-lg">
                  <div className="text-sm text-gray-400">Sync Status</div>
                  <div className={`text-xl font-bold ${getHealthColor(!hubInfo.info.isSyncing)}`}>
                    {hubInfo.computed.syncStatus}
                  </div>
                </div>
              </div>
            </div>

            {/* Database Statistics */}
            {hubInfo.info.dbStats && (
              <div className="bg-gray-900 border border-gray-700 rounded-lg p-6">
                <h2 className="text-xl font-bold mb-4">📊 Database Statistics</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 bg-blue-900 rounded-lg text-center">
                    <div className="text-3xl font-bold text-blue-300">
                      {formatNumber(hubInfo.computed.totalMessages)}
                    </div>
                    <div className="text-sm text-blue-200">Total Messages</div>
                    <div className="text-xs text-gray-400 mt-1">
                      {hubInfo.info.dbStats.numMessages.toLocaleString()} exact
                    </div>
                  </div>
                  <div className="p-4 bg-purple-900 rounded-lg text-center">
                    <div className="text-3xl font-bold text-purple-300">
                      {formatNumber(hubInfo.computed.totalUsers)}
                    </div>
                    <div className="text-sm text-purple-200">Total Users (FIDs)</div>
                    <div className="text-xs text-gray-400 mt-1">
                      {hubInfo.info.dbStats.numFidEvents.toLocaleString()} exact
                    </div>
                  </div>
                  <div className="p-4 bg-green-900 rounded-lg text-center">
                    <div className="text-3xl font-bold text-green-300">
                      {formatNumber(hubInfo.computed.totalUsernames)}
                    </div>
                    <div className="text-sm text-green-200">Usernames</div>
                    <div className="text-xs text-gray-400 mt-1">
                      {hubInfo.info.dbStats.numFnameEvents.toLocaleString()} exact
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Technical Details */}
            <div className="bg-gray-900 border border-gray-700 rounded-lg p-6">
              <h2 className="text-xl font-bold mb-4">🔧 Technical Details</h2>
              <div className="space-y-3">
                <div className="flex justify-between items-center p-3 bg-gray-800 rounded">
                  <span className="font-semibold">Hub Server:</span>
                  <span className="font-mono text-sm text-blue-400">{hubInfo.hubServer}</span>
                </div>
                <div className="flex justify-between items-center p-3 bg-gray-800 rounded">
                  <span className="font-semibold">Peer ID:</span>
                  <span className="font-mono text-xs text-gray-300 break-all">{hubInfo.info.peerId}</span>
                </div>
                <div className="flex justify-between items-center p-3 bg-gray-800 rounded">
                  <span className="font-semibold">Root Hash:</span>
                  <span className="font-mono text-xs text-gray-300">{hubInfo.info.rootHash}</span>
                </div>
                <div className="flex justify-between items-center p-3 bg-gray-800 rounded">
                  <span className="font-semibold">Hub Operator FID:</span>
                  <span className="font-mono text-sm text-yellow-400">{hubInfo.computed.operatorFid}</span>
                </div>
              </div>
            </div>

            {/* Raw Data */}
            <div className="bg-gray-900 border border-gray-700 rounded-lg p-6">
              <h2 className="text-xl font-bold mb-4">📋 Raw Hub Data</h2>
              <pre className="text-xs overflow-auto bg-black p-4 rounded border max-h-96">
                {JSON.stringify(hubInfo.info, null, 2)}
              </pre>
            </div>

            {/* Timestamp */}
            <div className="text-center text-gray-500 text-sm">
              Last updated: {new Date(hubInfo.timestamp).toLocaleString()}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
