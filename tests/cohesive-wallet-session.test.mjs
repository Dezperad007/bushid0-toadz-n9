/** Session reuse from / to /game, and the navigation/source guards that keep it cohesive. */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const read = (p) => readFileSync(join(root, p), "utf8")
const out = resolve(tmpdir(), `bushido-cohesive-${process.pid}`)
const fixture = join(root, "node_modules/.cache-cohesive-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `
export * as siwe from "test-root/lib/siwe-core";
export * as authFetch from "test-root/lib/auth-fetch";
export * as nav from "test-root/lib/app-navigation";
export * as points from "test-root/lib/points-sync";
`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`, "--external:next/server", `--outfile=${fixture}`,
  '--tsconfig-raw={"compilerOptions":{"verbatimModuleSyntax":true}}', "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)

function storage() {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
  }
}
globalThis.window = {
  localStorage: storage(),
  sessionStorage: storage(),
  location: { hostname: "bushidotoadz.world", origin: "https://bushidotoadz.world" },
}
globalThis.localStorage = window.localStorage
globalThis.sessionStorage = window.sessionStorage

const { siwe, authFetch, nav, points } = createRequire(import.meta.url)(fixture)
rmSync(out, { recursive: true, force: true })
rmSync(fixture, { force: true })

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url")
const tokenFor = (addr, exp = Math.floor(Date.now() / 1000) + 3600) => `${b64({ a: addr.toLowerCase(), exp })}.sig`
const valid = new Set()
let signatures = 0
let sessionMode = "ok"
globalThis.fetch = async (url, init = {}) => {
  const h = new Headers(init.headers)
  if (String(url).includes("/api/auth/siwe/session")) {
    if (sessionMode === "down") throw new Error("network down")
    const t = h.get("x-wallet-session")
    if (init.method === "DELETE") return Response.json({ success: true })
    if (t && valid.has(t)) return Response.json({ authenticated: true, wallet: authFetch.decodeWalletSessionToken(t).address })
    return Response.json({ authenticated: false })
  }
  if (String(url).includes("/api/auth/siwe/nonce")) return Response.json({ nonce: "n" + Math.random() })
  if (String(url).includes("/api/auth/siwe/verify")) {
    signatures++
    const addr = JSON.parse(init.body).message.address
    const t = tokenFor(addr)
    valid.add(t)
    return Response.json({ success: true, sessionToken: t })
  }
  throw new Error("unexpected fetch " + url)
}
const A = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const provider = { request: async ({ method }) => (method === "eth_accounts" ? [A] : "0xsig") }

test("signing in on / then opening /game reuses the same wallet session", async () => {
  await siwe.legacyEnsureWalletSession(provider, A)
  assert.equal(signatures, 1)
  // Full reload used to drop the in-memory header token; the cached 7-day session must restore it.
  authFetch.clearWalletSessionToken()
  assert.equal(await siwe.hasWalletSession(A), true)
  assert.equal(await siwe.waitForWalletSession(A), true)
  await siwe.legacyEnsureWalletSession(provider, A)
  assert.equal(signatures, 1, "game page must not ask for a second signature")
})

test("a transient session check does not wipe a cached home-page sign-in", async () => {
  sessionMode = "down"
  assert.equal(authFetch.hasCachedWalletSession(A), true)
  assert.equal(await siwe.hasWalletSession(A), true)
  sessionMode = "ok"
  assert.equal(await siwe.hasWalletSession(A), true)
  assert.equal(signatures, 1)
})

test("home navigates to SuperToby without a full reload that remounts wallet restore", () => {
  const page = read("app/page.tsx")
  assert.match(page, /router\.push\(appHref\(path/)
  assert.doesNotMatch(page, /window\.location\.href = qs \? `\$\{path\}\?\$\{qs\}` : path/)
  assert.match(page, /navigateToPage\("\/game"\)/)
  const game = read("app/game/page.tsx")
  assert.match(game, /waitForWalletSession/)
  assert.match(game, /Wallet signed in/)
  const bridge = read("components/privy/privy-bridge.tsx")
  assert.match(bridge, /walletsSeenRef/)
  assert.match(bridge, /first empty list as a disconnect/)
})

test("appHref keeps fid and wallet as a hard-reload fallback", () => {
  assert.equal(nav.appHref("/game"), "/game")
  assert.equal(nav.appHref("/game", { fid: 12, wallet: A }), `/game?fid=12&wallet=${A}`)
  assert.equal(nav.isAppNavPath("/game?wallet=0x1"), true)
})

test("points earned on /game mark the home totals dirty", () => {
  points.markPointsDirty()
  assert.equal(points.peekPointsDirty(), true)
  assert.equal(points.consumePointsDirty(), true)
  assert.equal(points.peekPointsDirty(), false)
})
