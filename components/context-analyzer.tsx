"use client"

import { useState } from "react"
import type { FrameContext, LocationContext } from "@/types/farcaster"

interface ContextAnalyzerProps {
  context: FrameContext | null
  capabilities: string[]
}

export function ContextAnalyzer({ context, capabilities }: ContextAnalyzerProps) {
  const [showDetails, setShowDetails] = useState(false)

  if (!context) {
    return (
      <div className="bg-red-900 p-3 rounded text-sm">
        <div className="font-semibold">❌ No Context Available</div>
        <div>App may not be running in Farcaster environment</div>
      </div>
    )
  }

  const getLocationIcon = (location?: LocationContext) => {
    if (!location) return "🏠"
    switch (location.type) {
      case "cast_embed":
        return "📝"
      case "cast_share":
        return "🔄"
      case "notification":
        return "🔔"
      case "launcher":
        return "🚀"
      case "channel":
        return "📺"
      default:
        return "❓"
    }
  }

  const getLocationDescription = (location?: LocationContext) => {
    if (!location) return "Direct access"
    switch (location.type) {
      case "cast_embed":
        return `Embedded in cast`
      case "cast_share":
        return `Shared cast`
      case "notification":
        return `From notification`
      case "launcher":
        return "Launched from app launcher"
      case "channel":
        return `From channel`
      default:
        return "Unknown context"
    }
  }

  return (
    <div className="bg-gray-800 p-3 rounded text-sm space-y-2">
      <div className="flex justify-between items-center">
        <h4 className="font-semibold">Context Analysis</h4>
        <button
          onClick={() => setShowDetails(!showDetails)}
          className="text-blue-400 hover:text-blue-300 text-xs transition-colors"
        >
          {showDetails ? "Hide" : "Show"} Details
        </button>
      </div>

      {/* Quick Overview */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <span className="text-gray-400">Launch:</span> {getLocationIcon(context.location)}{" "}
          {context.location?.type || "direct"}
        </div>
        <div>
          <span className="text-gray-400">Client:</span>{" "}
          {context.client && context.client.added ? "✅ Added" : "❌ Not Added"}
        </div>
        <div>
          <span className="text-gray-400">User:</span> @
          {context.user?.username || `FID ${context.user?.fid || "Unknown"}`}
        </div>
        <div>
          <span className="text-gray-400">Notifications:</span>{" "}
          {context.client?.notificationDetails ? "✅ Enabled" : "❌ Disabled"}
        </div>
      </div>

      <div className="text-xs text-gray-300">{getLocationDescription(context.location)}</div>

      {/* Detailed Information */}
      {showDetails && (
        <div className="space-y-3 pt-2 border-t border-gray-700">
          {/* User Details */}
          {context.user && (
            <div>
              <div className="font-semibold text-xs mb-1">User Information</div>
              <div className="text-xs space-y-1">
                <div>FID: {context.user.fid || "N/A"}</div>
                <div>Username: {context.user.username || "N/A"}</div>
                <div>Display Name: {context.user.displayName || "N/A"}</div>
                <div>Profile Image: {context.user.pfpUrl ? "Available" : "N/A"}</div>
              </div>
            </div>
          )}

          {/* Client Details */}
          {context.client && (
            <div>
              <div className="font-semibold text-xs mb-1">Client Information</div>
              <div className="text-xs space-y-1">
                <div>Client FID: {context.client.clientFid || "N/A"}</div>
                <div>App Added: {context.client.added ? "Yes" : "No"}</div>
                {context.client.safeAreaInsets && (
                  <div>
                    Safe Area: T:{context.client.safeAreaInsets.top} B:{context.client.safeAreaInsets.bottom} L:
                    {context.client.safeAreaInsets.left} R:{context.client.safeAreaInsets.right}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Capabilities */}
          <div>
            <div className="font-semibold text-xs mb-1">SDK Capabilities ({capabilities.length})</div>
            <div className="text-xs text-gray-300 max-h-20 overflow-y-auto">
              {capabilities.length > 0 ? capabilities.join(", ") : "None detected"}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
