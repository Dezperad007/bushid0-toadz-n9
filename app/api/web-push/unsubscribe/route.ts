import { type NextRequest, NextResponse } from "next/server"
import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { parsePushSubscription } from "@/lib/web-push-shared"
import { pushDb, WEB_PUSH_TABLE } from "@/lib/web-push-server"

export const dynamic = "force-dynamic"

/**
 * Remove a subscription. The caller must present the full subscription
 * (endpoint + keys); a row is only deleted when endpoint AND auth secret match,
 * so knowing someone's endpoint URL alone is not enough.
 */
export async function POST(request: NextRequest) {
  const body = await parseJsonBody(request)
  if (!body.ok) return badJsonResponse()
  const parsed = parsePushSubscription(body.data?.subscription)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { error } = await pushDb()
    .from(WEB_PUSH_TABLE)
    .delete()
    .eq("endpoint", parsed.value.endpoint)
    .eq("auth", parsed.value.auth)
  if (error) {
    console.error("[web-push] unsubscribe failed:", error.message)
    return NextResponse.json({ error: "Could not remove subscription" }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}
