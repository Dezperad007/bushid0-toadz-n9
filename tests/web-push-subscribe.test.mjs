/** Subscribe route: preview origins rejected, production origins recorded (mocked DB, no network). */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-webpush-sub-${process.pid}`)
const fixture = join(root, "node_modules/.cache-webpush-subscribe-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `export { POST } from "test-root/app/api/web-push/subscribe/route";\n`)
writeFileSync(join(out, "empty.js"), "module.exports = {}\n")
writeFileSync(join(out, "fake-push-server.js"), `
module.exports = {
  WEB_PUSH_TABLE: "web_push_subscriptions",
  pushDb() {
    return {
      from() {
        return {
          upsert(row) {
            globalThis.__upserts.push({ ...row })
            if (globalThis.__missingOrigin && Object.prototype.hasOwnProperty.call(row, "origin")) {
              return Promise.resolve({ error: { code: "PGRST204", message: "Could not find the 'origin' column of 'web_push_subscriptions' in the schema cache" } })
            }
            return Promise.resolve({ error: null })
          },
        }
      },
    }
  },
}
`)
writeFileSync(join(out, "fake-identity.js"), `module.exports = { getVerifiedIdentity: async () => null }\n`)
writeFileSync(join(out, "fake-rate-limit.js"), `
module.exports = {
  clientIp: () => "127.0.0.1",
  rateLimit: () => ({ ok: true, limit: 20, remaining: 19, resetAt: Date.now() + 1000 }),
  sharedRateLimit: async () => ({ ok: true, limit: 20, remaining: 19, resetAt: Date.now() + 1000 }),
}
`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`,
  `--alias:@/lib/web-push-server=${join(out, "fake-push-server.js")}`,
  `--alias:@/lib/verified-identity=${join(out, "fake-identity.js")}`,
  `--alias:@/lib/rate-limit=${join(out, "fake-rate-limit.js")}`,
  "--external:next/server",
  `--outfile=${fixture}`,
  '--tsconfig-raw={"compilerOptions":{"verbatimModuleSyntax":true}}', "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
const { POST } = createRequire(import.meta.url)(fixture)
rmSync(out, { recursive: true, force: true })

const P256 = "B" + "A".repeat(86)
const AUTH = "A".repeat(22)
const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: P256, auth: AUTH } }

function req(url, { origin, host, referer, bodyOrigin } = {}) {
  const headers = { "content-type": "application/json" }
  if (origin) headers.origin = origin
  if (host) headers.host = host
  if (referer) headers.referer = referer
  const payload = { subscription }
  if (bodyOrigin) payload.origin = bodyOrigin
  return new Request(url, { method: "POST", headers, body: JSON.stringify(payload) })
}

test("subscribe records origin for the canonical production hosts", async () => {
  process.env.NODE_ENV = "production"
  for (const host of ["bushidotoadz.world", "www.bushidotoadz.world"]) {
    globalThis.__upserts = []
    globalThis.__missingOrigin = false
    const origin = `https://${host}`
    const res = await POST(req(`${origin}/api/web-push/subscribe`, { origin, host, bodyOrigin: origin }))
    assert.equal(res.status, 200, host)
    assert.equal(globalThis.__upserts.length, 1)
    assert.equal(globalThis.__upserts[0].origin, origin)
    assert.equal(globalThis.__upserts[0].endpoint, subscription.endpoint)
  }
})

test("subscribe rejects preview Origin, Referer, Host, and body.origin", async () => {
  process.env.NODE_ENV = "production"
  const preview = "https://bushid0toadtrackerworld-ltxvgwp2p-toadbuildguild-projects.vercel.app"
  const cases = [
    { url: `${preview}/api/web-push/subscribe`, origin: preview, host: "bushid0toadtrackerworld-ltxvgwp2p-toadbuildguild-projects.vercel.app" },
    { url: "https://bushidotoadz.world/api/web-push/subscribe", origin: preview, host: "bushidotoadz.world" },
    { url: "https://bushidotoadz.world/api/web-push/subscribe", origin: "https://bushidotoadz.world", host: "preview.vercel.app" },
    { url: "https://bushidotoadz.world/api/web-push/subscribe", origin: "https://bushidotoadz.world", host: "bushidotoadz.world", referer: `${preview}/` },
    { url: "https://bushidotoadz.world/api/web-push/subscribe", origin: "https://bushidotoadz.world", host: "bushidotoadz.world", bodyOrigin: preview },
    { url: "https://toadtracker.vercel.app/api/web-push/subscribe", origin: "https://toadtracker.vercel.app", host: "toadtracker.vercel.app" },
  ]
  for (const c of cases) {
    globalThis.__upserts = []
    const res = await POST(req(c.url, c))
    assert.equal(res.status, 403, JSON.stringify(c))
    assert.equal(globalThis.__upserts.length, 0)
  }
})

test("subscribe still saves when the origin column has not been migrated yet", async () => {
  process.env.NODE_ENV = "production"
  globalThis.__upserts = []
  globalThis.__missingOrigin = true
  const origin = "https://bushidotoadz.world"
  const res = await POST(req(`${origin}/api/web-push/subscribe`, { origin, host: "bushidotoadz.world" }))
  globalThis.__missingOrigin = false
  assert.equal(res.status, 200)
  assert.equal(globalThis.__upserts.length, 2)
  assert.equal(globalThis.__upserts[0].origin, origin)
  assert.equal("origin" in globalThis.__upserts[1], false)
})
