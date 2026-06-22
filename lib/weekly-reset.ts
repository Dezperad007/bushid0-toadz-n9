// Calculate time until next Sunday 4:00 AM UTC (matches cron schedule)
// This is when the weekly points reset occurs
export function getTimeUntilSundayReset(): {
  days: number
  hours: number
  minutes: number
  seconds: number
  totalSeconds: number
  display: string
} {
  const now = new Date()
  
  // Calculate next Sunday at 04:00 UTC (matches cron: "0 4 * * 0")
  const dayOfWeek = now.getUTCDay() // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  
  let nextSunday = new Date(now)
  nextSunday.setUTCHours(4, 0, 0, 0) // 4:00 AM UTC
  
  // Calculate days until next Sunday
  if (dayOfWeek === 0) {
    // Today is Sunday - check if reset time has passed
    if (now.getTime() >= nextSunday.getTime()) {
      // Reset already happened today, next one is in 7 days
      nextSunday.setUTCDate(nextSunday.getUTCDate() + 7)
    }
  } else {
    // Add days until next Sunday
    const daysUntilSunday = 7 - dayOfWeek
    nextSunday.setUTCDate(nextSunday.getUTCDate() + daysUntilSunday)
  }

  const totalSeconds = Math.max(0, Math.floor((nextSunday.getTime() - now.getTime()) / 1000))
  
  const days = Math.floor(totalSeconds / (24 * 3600))
  const hours = Math.floor((totalSeconds % (24 * 3600)) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  const display = `${days}d ${hours}h ${minutes}m ${seconds}s`

  return {
    days,
    hours,
    minutes,
    seconds,
    totalSeconds,
    display,
  }
}
