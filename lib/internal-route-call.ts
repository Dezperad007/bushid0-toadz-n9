import { NextRequest } from "next/server"

/**
 * Call another API route of THIS app in-process instead of fetch()-ing our own
 * URL. A self-fetch leaves the function and re-enters through Vercel's edge,
 * where preview Deployment Protection answers 401 (no Vercel login on a
 * server-to-server request). In-process calls behave the same everywhere and
 * skip a network hop. Same contract as fetch(): always resolves to a Response;
 * a handler that throws becomes a 500, like the HTTP route would.
 */
type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE"
type Handler = (request: NextRequest) => Promise<Response> | Response
export type RouteModule = Partial<Record<Method, Handler>>

export async function callRouteInProcess(
  load: () => Promise<RouteModule>,
  url: string | URL,
  init: { method?: Method; headers?: HeadersInit; body?: string } = {},
): Promise<Response> {
  const method = init.method ?? "GET"
  try {
    const handler = (await load())[method]
    if (!handler) return Response.json({ error: "Method not allowed" }, { status: 405 })
    return await handler(new NextRequest(url, { method, headers: init.headers, body: init.body }))
  } catch (error) {
    console.error("[internal-route-call] handler failed:", error)
    return Response.json({ error: "Internal route error" }, { status: 500 })
  }
}
