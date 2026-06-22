// Setup daily notifications using Vercel Cron Jobs
// This script runs every day at 12:00 UTC (7:00 AM EST)

const DAILY_NOTIFICATION_URL = process.env.NEXT_PUBLIC_BASE_URL + "/api/daily-notifications"

async function sendDailyNotifications() {
  try {
    console.log("🌅 Starting daily notification job...")

    const response = await fetch(DAILY_NOTIFICATION_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
    })

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    }

    const result = await response.json()
    console.log("✅ Daily notifications sent:", result)

    return result
  } catch (error) {
    console.error("❌ Daily notification job failed:", error)
    throw error
  }
}

// Export for Vercel cron job
module.exports = { sendDailyNotifications }

// Run if called directly
if (require.main === module) {
  sendDailyNotifications()
    .then(() => process.exit(0))
    .catch(() => process.exit(1))
}
