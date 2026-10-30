import { NextResponse } from "next/server"

/** Parse a JSON request body without throwing. Empty or malformed bodies → { ok: false }. */
export async function parseJsonBody(req: Request): Promise<{ ok: true; data: any } | { ok: false }> {
  try {
    const text = await req.text()
    if (!text.trim()) return { ok: false }
    return { ok: true, data: JSON.parse(text) }
  } catch {
    return { ok: false }
  }
}

export function badJsonResponse(): NextResponse<any> {
  return NextResponse.json({ error: "Invalid request body" }, { status: 400 })
}
