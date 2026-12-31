import { ImageResponse } from "next/og"
import { NextResponse, type NextRequest } from "next/server"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { clampCycleNumber, cycleDisplayName } from "@/lib/tournament-cycles"
import { resolveCycleShareView } from "@/lib/cycle-share-release"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const revalidate = 0

async function staticArt(relPath: string): Promise<string | null> {
  try {
    const bytes = await readFile(join(process.cwd(), "public", relPath.replace(/^\//, "")))
    return `data:image/jpeg;base64,${bytes.toString("base64")}`
  } catch {
    return null
  }
}

/** Public OG / Twitter card for a Cycle start, reminder, end, countdown, or gate. Cycle 1 uses the approved art. */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const cycleNumber = clampCycleNumber(searchParams.get("cycle") || "1")
  const view = await resolveCycleShareView({
    cycleNumber,
    eventParam: searchParams.get("event"),
    artParam: searchParams.get("art") ?? searchParams.get("variant"),
    host: request.headers.get("host"),
  })
  const event = view.event || "start"
  const imagePath = view.imagePath

  if (imagePath.startsWith("/images/cycles/")) {
    return NextResponse.redirect(new URL(imagePath, request.url), 308)
  }

  const copy = { title: view.title, body: view.description }
  const art = await staticArt(imagePath)

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          background: "radial-gradient(circle at 50% 30%, #0a2a52 0%, #001126 55%, #000a17 100%)",
          color: "white",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {art ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={art} alt="" width={1280} height={720} style={{ position: "absolute", inset: 0, objectFit: "cover" }} />
        ) : null}
        <div
          style={{
            position: "absolute",
            inset: 24,
            border: "4px solid #e0b23a",
            borderRadius: 28,
            opacity: 0.7,
            display: "flex",
          }}
        />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 16,
            padding: 56,
            background: art ? "linear-gradient(transparent, rgba(0,13,26,0.92))" : "transparent",
          }}
        >
          <div style={{ display: "flex", color: "#e0b23a", fontSize: 22, letterSpacing: 6, textTransform: "uppercase" }}>
            {cycleDisplayName(cycleNumber)} of 7
          </div>
          <div style={{ display: "flex", fontSize: 48, fontWeight: 700, lineHeight: 1.15 }}>{copy.title}</div>
          <div style={{ display: "flex", fontSize: 26, lineHeight: 1.35, color: "#dbeafe" }}>{copy.body}</div>
        </div>
      </div>
    ),
    { width: 1280, height: 720 },
  )
}
