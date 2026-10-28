import { type NextRequest, NextResponse } from "next/server"
import { put } from "@vercel/blob"
import { randomBytes } from "node:crypto"
import { getVerifiedIdentity } from "@/lib/verified-identity"

const MAX_BYTES = 2 * 1024 * 1024
const ALLOWED: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
}

/** Check magic bytes so a renamed/mislabelled file can't slip through on Content-Type alone. */
function sniff(buf: Uint8Array): string | null {
  const b = (i: number) => buf[i]
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image/png"
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg"
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return "image/gif"
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50)
    return "image/webp"
  return null
}

export async function POST(request: NextRequest) {
  try {
    const identity = await getVerifiedIdentity(request)
    if (!identity) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 })
    }

    const len = Number(request.headers.get("content-length") || 0)
    if (len > MAX_BYTES + 64 * 1024) {
      return NextResponse.json({ error: "Image must be under 2MB" }, { status: 413 })
    }

    const formData = await request.formData()
    const file = (formData as unknown as { get(name: string): unknown }).get("file")
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 })
    }
    if (file.size === 0 || file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Image must be under 2MB" }, { status: 413 })
    }

    const buf = new Uint8Array(await file.arrayBuffer())
    const detected = sniff(buf)
    if (!detected || !ALLOWED[detected] || (file.type && file.type !== detected)) {
      return NextResponse.json({ error: "Only PNG, JPEG, WebP or GIF images are allowed" }, { status: 415 })
    }

    const filename = `pfp/${randomBytes(16).toString("hex")}.${ALLOWED[detected]}`
    const blob = await put(filename, Buffer.from(buf), {
      access: "public",
      addRandomSuffix: false,
      contentType: detected,
    })

    return NextResponse.json({ url: blob.url })
  } catch (error) {
    console.error("Upload error:", error)
    return NextResponse.json({ error: "Failed to upload image" }, { status: 500 })
  }
}
