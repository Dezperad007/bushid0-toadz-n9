import { NextResponse } from "next/server"
import { MAX_JSON_BODY_BYTES, jsonBodyTooLarge } from "@/lib/json-body-limit"

export { MAX_JSON_BODY_BYTES }

export type ParsedJsonBody =
  | { ok: true; data: any }
  | { ok: false; tooLarge?: boolean }

/** Parse a JSON request body without throwing. Empty or malformed bodies → { ok: false }. */
export async function parseJsonBody(req: Request): Promise<ParsedJsonBody> {
  try {
    const declaredRaw = req.headers.get("content-length")
    const declared = declaredRaw ? Number(declaredRaw) : null
    if (jsonBodyTooLarge(0, declared)) return { ok: false, tooLarge: true }

    const text = await req.text()
    if (jsonBodyTooLarge(text.length, declared)) return { ok: false, tooLarge: true }
    if (!text.trim()) return { ok: false }
    return { ok: true, data: JSON.parse(text) }
  } catch {
    return { ok: false }
  }
}

export function badJsonResponse(parsed?: { tooLarge?: boolean }): NextResponse<any> {
  if (parsed?.tooLarge) {
    return NextResponse.json({ error: "Request body too large" }, { status: 413 })
  }
  return NextResponse.json({ error: "Invalid request body" }, { status: 400 })
}
