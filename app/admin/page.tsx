import { notFound } from "next/navigation"

import { AdminClient } from "./admin-client"

export const dynamic = "force-dynamic"

// Hidden from the public. The token-distribution calls it makes need the internal secret anyway.
// Set ENABLE_ADMIN_PAGE=1 (e.g. in a preview env) to show it.
export default function AdminPage() {
  if (process.env.ENABLE_ADMIN_PAGE !== "1") notFound()
  return <AdminClient />
}
