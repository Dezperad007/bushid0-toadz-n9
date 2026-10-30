// Embed-readiness check for riddle share images (fc:miniapp needs 3:2, < 10 MB, absolute https URL).
// Usage: node scripts/check-riddle-embeds.mjs [baseUrl]  (baseUrl optional: also fetches /share/riddle/<id> meta)
import { readFileSync, statSync } from "node:fs"
const src = readFileSync("lib/toby-lore.ts", "utf8")
const block = src.match(/export const RIDDLE_IMAGE_FILES[^{]*{([\s\S]*?)}/)[1]
const entries = [...block.matchAll(/^\s*"([^"]+)":\s*"([^"]+)"/gm)].map((m) => [m[1], m[2]])
if (!entries.length) { console.error("no RIDDLE_IMAGE_FILES entries found"); process.exit(1) }
const base = process.argv[2]
let bad = 0
function dims(buf) {
  if (buf[0] === 0x89) return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
  for (let i = 2; i < buf.length; ) {
    const marker = buf[i + 1], len = buf.readUInt16BE(i + 2)
    if (marker >= 0xc0 && marker <= 0xc3) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)]
    i += 2 + len
  }
  return [0, 0]
}
for (const [id, file] of entries) {
  const path = `public/riddles/${file}`
  const buf = readFileSync(path), [w, h] = dims(buf), kb = Math.round(statSync(path).size / 1024)
  const ok = Math.abs(w / h - 1.5) < 0.01 && kb < 10240
  let meta = ""
  if (base) {
    const html = await (await fetch(`${base}/share/riddle/${id}`)).text()
    const m = html.match(/name="fc:miniapp" content="([^"]+)"/)
    const embed = m ? JSON.parse(m[1].replaceAll("&quot;", '"').replaceAll("&amp;", "&")) : null
    const imgOk = embed?.imageUrl?.endsWith(`/riddles/${file}`) && /^https?:\/\//.test(embed.imageUrl)
    meta = imgOk ? ` embed ✓ ${embed.imageUrl} [${embed.button?.title}]` : " embed ✗"
    if (!imgOk) bad++
  }
  if (!ok) bad++
  console.log(`${ok ? "✓" : "✗"} ${id}: ${file} ${w}x${h} ${kb}KB${meta}`)
}
process.exit(bad ? 1 : 0)
