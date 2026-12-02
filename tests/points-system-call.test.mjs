/** Points awards must not depend on an HTTP self-fetch (blocked by Vercel Deployment Protection on previews). */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-points-call-${process.pid}`)
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `export * from "test-root/lib/points-system-call";\nexport { isInternalRequest } from "test-root/lib/internal-auth";\n`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`, "--external:next/server", `--outfile=${join(root, "node_modules/.cache-points-call-fixture.cjs")}`,
  '--tsconfig-raw={"compilerOptions":{"verbatimModuleSyntax":true}}', "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
// Output lives inside the repo's node_modules so the external "next/server" resolves.
const fixture = join(root, "node_modules/.cache-points-call-fixture.cjs")
const mod = createRequire(import.meta.url)(fixture)
rmSync(out, { recursive: true, force: true })
rmSync(fixture, { force: true })

const FAKE_SECRET = "test-internal-secret-0123456789" // test-only value, not a real key

function recorder() {
  const calls = []
  const make = (method) => async (req) => {
    calls.push({ method, url: req.url, auth: req.headers.get("x-internal-auth"), body: method === "GET" ? null : await req.text() })
    return Response.json({ ok: true, method })
  }
  return { calls, handlers: { GET: make("GET"), POST: make("POST"), PATCH: make("PATCH") } }
}

test("POST is dispatched in-process with the internal header and never hits the network", async () => {
  process.env.INTERNAL_SECRET = FAKE_SECRET
  const realFetch = globalThis.fetch
  globalThis.fetch = () => { throw new Error("network self-fetch must not be used") }
  try {
    const { calls, handlers } = recorder()
    const res = await mod.callPointsSystem(handlers, "POST", "https://preview-abc.vercel.app", {
      body: { fid: -12345, activityType: "market_refresh", metadata: {} },
    })
    assert.equal(res.status, 200)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].method, "POST")
    assert.equal(new URL(calls[0].url).pathname, "/api/points-system")
    assert.equal(calls[0].auth, FAKE_SECRET)
    assert.deepEqual(JSON.parse(calls[0].body), { fid: -12345, activityType: "market_refresh", metadata: {} })
  } finally {
    globalThis.fetch = realFetch
    delete process.env.INTERNAL_SECRET
  }
})

test("GET carries fid/action as query params and the internal secret", async () => {
  process.env.INTERNAL_SECRET = FAKE_SECRET
  try {
    const { calls, handlers } = recorder()
    await mod.callPointsSystem(handlers, "GET", "https://bushidotoadz.world", { search: { fid: "42", action: "cooldown-status" } })
    const u = new URL(calls[0].url)
    assert.equal(u.searchParams.get("fid"), "42")
    assert.equal(u.searchParams.get("action"), "cooldown-status")
    assert.equal(calls[0].auth, FAKE_SECRET)
  } finally {
    delete process.env.INTERNAL_SECRET
  }
})

test("the request passes the same isInternalRequest() gate points-system enforces", async () => {
  process.env.INTERNAL_SECRET = FAKE_SECRET
  try {
    let accepted = null
    const gate = async (req) => { accepted = mod.isInternalRequest(req); return Response.json({}) }
    await mod.callPointsSystem({ GET: gate, POST: gate, PATCH: gate }, "POST", "https://x.vercel.app", { body: { fid: 1, activityType: "app_share" } })
    assert.equal(accepted, true)
  } finally {
    delete process.env.INTERNAL_SECRET
  }
})

test("PATCH routes to the PATCH handler", async () => {
  const { calls, handlers } = recorder()
  await mod.callPointsSystem(handlers, "PATCH", "https://bushidotoadz.world", { body: { fid: 7, baseAppProfile: { username: "t" } } })
  assert.equal(calls[0].method, "PATCH")
})

test("an internal 401/403 is reported to the browser as a server error, not as a bad user session", () => {
  assert.equal(mod.clientStatusForUpstream(401), 502)
  assert.equal(mod.clientStatusForUpstream(403), 502)
  assert.equal(mod.clientStatusForUpstream(429), 429)
  assert.equal(mod.clientStatusForUpstream(400), 400)
  assert.equal(mod.clientStatusForUpstream(500), 500)
  assert.equal(mod.upstreamErrorCode(401), "POINTS_SYSTEM_ERROR")
  assert.equal(mod.upstreamErrorCode(429), "RATE_LIMITED")
  assert.equal(mod.upstreamErrorCode(400), "POINTS_REJECTED")
})

test("/api/auth/points no longer self-fetches /api/points-system over HTTP", () => {
  const src = readFileSync(join(root, "app/api/auth/points/route.ts"), "utf8")
  assert.doesNotMatch(src, /fetch\(\s*pointsUrl/)
  assert.doesNotMatch(src, /\/api\/points-system`/)
  assert.match(src, /callPointsSystem\(await loadPointsSystem\(\), "POST"/)
  assert.match(src, /callPointsSystem\(await loadPointsSystem\(\), "GET"/)
})
