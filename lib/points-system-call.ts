import { NextRequest } from "next/server"
import { internalAuthHeaders } from "@/lib/internal-auth"

/**
 * In-process call from /api/auth/points to the /api/points-system handlers.
 *
 * Why not fetch(): an HTTP self-fetch leaves the function and comes back in
 * through Vercel's edge. On preview deployments that edge enforces Deployment
 * Protection, so the server-to-server request has no Vercel login and gets a
 * 401 "Protected deployment" page. Every reveal, share, and daily-login award
 * on a preview link was therefore rejected even though the caller's session
 * was valid. Calling the handler directly avoids the extra hop on every
 * deployment, keeps the internal secret inside the process, and still runs the
 * same isInternalRequest() check in points-system.
 */
type Handler = (request: NextRequest) => Promise<Response>
export type PointsSystemHandlers = { GET: Handler; POST: Handler; PATCH: Handler }

export async function callPointsSystem(
  handlers: PointsSystemHandlers,
  method: "GET" | "POST" | "PATCH",
  origin: string,
  options: { search?: Record<string, string>; body?: unknown } = {},
): Promise<Response> {
  const url = new URL("/api/points-system", origin)
  for (const [k, v] of Object.entries(options.search ?? {})) url.searchParams.set(k, v)
  const request = new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json", ...(method === "GET" ? {} : internalAuthHeaders()) },
    body: method === "GET" ? undefined : JSON.stringify(options.body ?? {}),
  })
  return handlers[method](request)
}

/**
 * Status to send back to the browser for a failed points-system answer.
 * A 401/403 from points-system means OUR internal hop was refused (secret
 * missing or mismatched), not that the user's session is bad. Relaying it as
 * 401 made the client wipe its wallet session and ask for a fresh signature,
 * then fail again. Report it as a 502 server error instead.
 */
export function clientStatusForUpstream(status: number): number {
  return status === 401 || status === 403 ? 502 : status
}

export function upstreamErrorCode(status: number): string {
  if (status === 429) return "RATE_LIMITED"
  if (status === 401 || status === 403 || status >= 500) return "POINTS_SYSTEM_ERROR"
  return "POINTS_REJECTED"
}
