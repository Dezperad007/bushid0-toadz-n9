/** Read-only JSON-RPC methods the public Coinbase RPC relay will forward. */
export const ALLOWED_RPC_METHODS = ["eth_call", "eth_getBalance", "eth_blockNumber", "eth_chainId", "eth_getCode"] as const

export function isAllowedRpcMethod(method: unknown): boolean {
  return typeof method === "string" && (ALLOWED_RPC_METHODS as readonly string[]).includes(method)
}

/** A single, well-formed, allow-listed request. Batches and anything else are refused. */
export function validateRpcRequest(body: unknown): { ok: true; request: { jsonrpc: string; id: unknown; method: string; params: unknown[] } } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Batch or malformed requests are not allowed" }
  const b = body as Record<string, unknown>
  if (!isAllowedRpcMethod(b.method)) return { ok: false, error: "Method not allowed" }
  if (b.params !== undefined && !Array.isArray(b.params)) return { ok: false, error: "params must be an array" }
  return { ok: true, request: { jsonrpc: "2.0", id: b.id ?? 1, method: b.method as string, params: (b.params as unknown[]) ?? [] } }
}
