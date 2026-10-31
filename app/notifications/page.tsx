import { notFound } from "next/navigation"

import { NotificationsClient } from "./notifications-client"

export const dynamic = "force-dynamic"

// Operator tool (broadcasts need CRON_SECRET anyway); hidden from the public like /admin.
// Set ENABLE_ADMIN_PAGE=1 (e.g. in a preview env) to show it.
export default function NotificationsPage() {
  if (process.env.ENABLE_ADMIN_PAGE !== "1") notFound()
  return <NotificationsClient />
}
