"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"

export function NotificationsClient() {
  const [notificationStatus, setNotificationStatus] = useState<any>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [adminSecret, setAdminSecret] = useState("")

  useEffect(() => {
    fetchNotificationStatus()
  }, [])

  const fetchNotificationStatus = async () => {
    try {
      const response = await fetch("/api/notification-status")
      if (response.ok) {
        const status = await response.json()
        setNotificationStatus(status)
      }
    } catch (error) {
      console.error("Failed to fetch notification status:", error)
    } finally {
      setIsLoading(false)
    }
  }

  const sendBroadcastNotification = async () => {
    if (!adminSecret) {
      alert("Enter the CRON_SECRET to send a broadcast")
      return
    }
    if (!confirm("Send this notification to every user with notifications enabled?")) return
    try {
      const response = await fetch("/api/send-notification", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminSecret}`,
        },
        body: JSON.stringify({
          notificationId: `broadcast-${Date.now()}`,
          title: "🐸 Toad Update!",
          body: "New holder data available!",
          targetUrl: window.location.origin,
        }),
      })

      if (response.ok) {
        const result = await response.json()
        const n = result.neynar ?? {}
        alert(
          typeof n.delivered === "number"
            ? `Broadcast delivered to ${n.delivered} of ${n.intended ?? n.delivered} subscriptions${typeof n.invalid === "number" ? ` (${n.invalid} no longer valid)` : ""}.`
            : `Broadcast accepted by Neynar${n.status ? ` (${n.status})` : ""}. Counts appear once the campaign finishes.`,
        )
      } else {
        const error = await response.json()
        alert(`Failed to send broadcast: ${error.error}`)
      }
    } catch (error) {
      console.error("Failed to send broadcast:", error)
      alert("Failed to send broadcast")
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <div>Loading notification status...</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-black text-white p-5">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-2xl font-bold mb-5">📱 Notification Management</h1>

        <div className="space-y-6">
          {/* Status Overview */}
          <div className="bg-gray-900 p-4 rounded-lg">
            <h2 className="text-lg font-semibold mb-3">Status Overview</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="text-2xl font-bold text-green-400">
                  {notificationStatus?.totalUsersWithNotifications || 0}
                </div>
                <div className="text-sm text-gray-400">Users with notifications enabled</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-blue-400">{notificationStatus?.userFids?.length || 0}</div>
                <div className="text-sm text-gray-400">Total registered users</div>
              </div>
            </div>
          </div>

          {/* User List */}
          {notificationStatus?.tokens && notificationStatus.tokens.length > 0 && (
            <div className="bg-gray-900 p-4 rounded-lg">
              <h3 className="text-lg font-semibold mb-3">Users with Notifications</h3>
              <div className="space-y-2">
                {notificationStatus.tokens.map((token: any) => (
                  <div key={token.fid} className="flex justify-between items-center p-2 bg-gray-800 rounded">
                    <div>FID: {token.fid}</div>
                    <div className="text-green-400">✅ Enabled</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="bg-gray-900 p-4 rounded-lg">
            <h3 className="text-lg font-semibold mb-3">Actions</h3>
            <div className="space-y-3">
              <label className="block text-sm text-gray-400">
                Admin secret (CRON_SECRET)
                <input
                  type="password"
                  value={adminSecret}
                  onChange={(e) => setAdminSecret(e.target.value)}
                  autoComplete="off"
                  className="mt-1 block w-full max-w-sm rounded border border-gray-700 bg-gray-800 px-3 py-2 text-white"
                />
              </label>
              <Button
                onClick={sendBroadcastNotification}
                disabled={!notificationStatus?.totalUsersWithNotifications || !adminSecret}
                className="bg-orange-600 hover:bg-orange-700 disabled:bg-gray-600"
              >
                Send Broadcast Notification
              </Button>
              <Button onClick={fetchNotificationStatus} className="bg-blue-600 hover:bg-blue-700">
                Refresh Status
              </Button>
            </div>
          </div>

          {/* Navigation */}
          <div className="flex gap-3">
            <Button onClick={() => (window.location.href = "/")} className="bg-[#06224a] border border-[#e0b23a]/50 hover:bg-[#0a2d5e]">
              Back to Main App
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
