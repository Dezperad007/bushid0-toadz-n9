/** Self-calls between API routes run in-process (no HTTP hop through preview Deployment Protection). */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-route-call-${process.pid}`)
const fixture = join(root, "node_modules/.cache-route-call-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `export * from "test-root/lib/internal-route-call";\n`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`, "--external:next/server", `--outfile=${fixture}`,
  '--tsconfig-raw={"compilerOptions":{"verbatimModuleSyntax":true}}', "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
const { callRouteInProcess } = createRequire(import.meta.url)(fixture)
rmSync(out, { recursive: true, force: true })
rmSync(fixture, { force: true })

test("dispatches GET with the full URL and never uses the network", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = () => { throw new Error("network self-fetch must not be used") }
  try {
    let seen
    const res = await callRouteInProcess(async () => ({ GET: async (req) => { seen = req; return Response.json({ ok: 1 }) } }),
      "https://preview.vercel.app/api/leaderboard?limit=25&currentWallet=0xabc")
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: 1 })
    assert.equal(seen.method, "GET")
    assert.equal(seen.nextUrl.searchParams.get("limit"), "25")
  } finally {
    globalThis.fetch = realFetch
  }
})

test("passes POST body and headers through", async () => {
  let body, ct
  await callRouteInProcess(async () => ({ POST: async (req) => { body = await req.json(); ct = req.headers.get("content-type"); return Response.json({}) } }),
    "https://x/api/coinbase-market-data", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
  assert.deepEqual(body, {})
  assert.equal(ct, "application/json")
})

test("a throwing handler becomes a 500 like the HTTP route; a missing method is 405", async () => {
  const orig = console.error
  console.error = () => {}
  try {
    const res = await callRouteInProcess(async () => ({ GET: async () => { throw new Error("boom") } }), "https://x/api/a")
    assert.equal(res.status, 500)
  } finally { console.error = orig }
  const res2 = await callRouteInProcess(async () => ({ GET: async () => Response.json({}) }), "https://x/api/a", { method: "POST", body: "{}" })
  assert.equal(res2.status, 405)
})

test("converted routes no longer self-fetch their own origin", () => {
  for (const f of ["app/api/toad-agent/route.ts", "app/api/auth/points/route.ts"]) {
    const src = readFileSync(join(root, f), "utf8")
    assert.doesNotMatch(src, /fetch\(\s*`\$\{(internalBaseUrl|origin|internalOrigin|baseUrl)/, f)
  }
  const img = readFileSync(join(root, "lib/claim-og-image.tsx"), "utf8")
  assert.match(img, /readFile\(/)
  assert.match(readFileSync(join(root, "app/api/claim-image/route.tsx"), "utf8"), /claimOgImageResponse/)
  assert.match(readFileSync(join(root, "app/share/claim/og/route.tsx"), "utf8"), /claimOgImageResponse/)
})
