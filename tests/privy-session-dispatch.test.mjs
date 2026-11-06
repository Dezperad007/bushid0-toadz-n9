/** Tests client-side identity routing using mocked HTTP, never real keys or transactions. */
import test, { before } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-dispatch-${process.pid}`)
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `
export * as dispatcher from "test-root/lib/privy/session-dispatch";
export * as provider from "test-root/lib/privy/provider";
export * as status from "test-root/lib/privy/bridge-status";
export { createPrivyWalletSession, retryPrivyWalletSession, beginPrivyWalletTransition } from "test-root/lib/privy/session";
`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=esm",
  `--alias:test-root=${root}`, `--alias:@=${root}`, `--outfile=${join(out, "fixture.mjs")}`,
  '--tsconfig-raw={"compilerOptions":{"verbatimModuleSyntax":true}}', "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 30000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
const loaded = await import(pathToFileURL(join(out, "fixture.mjs")).href)
const { provider, status, dispatcher, createPrivyWalletSession, retryPrivyWalletSession, beginPrivyWalletTransition } = loaded
const ensureActiveWalletSession = dispatcher.ensureActiveWalletSession
assert.equal(typeof ensureActiveWalletSession, "function")
status.markPrivyBridgeActive(false)
rmSync(out, { recursive: true, force: true })
const address = "0x1111111111111111111111111111111111111111"
const raw = { request: async () => [] }
status.markPrivyBridgeActive(false)
let originalWindow
let originalFetch
function mockHttp(session) {
  originalWindow = globalThis.window
  originalFetch = globalThis.fetch
  const requests = []
  globalThis.window = { location: { hostname: "bushidotoadz.world", origin: "https://bushidotoadz.world" }, localStorage: { getItem: () => null, setItem: (_, value) => { globalThis.window.localStorage.lastStored = value }, removeItem: () => {} }, sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } }
  globalThis.fetch = async function fetch(url, init) {
    requests.push(url)
    const pathname = new URL(url, "https://bushidotoadz.world").pathname
    if (pathname.endsWith("/session")) {
      if (init?.method === "DELETE") return new Response(JSON.stringify({ success: true }), { status: 200 })
      return new Response(JSON.stringify(session ?? { authenticated: false }), { status: 200 })
    }
    if (pathname.endsWith("/nonce")) return new Response(JSON.stringify({ nonce: "TEST-NONCE" }), { status: 200 })
    if (pathname.endsWith("/verify")) return new Response(JSON.stringify({ sessionToken: "TEST-SESSION" }), { status: 200 })
    throw new Error("Unexpected test request")
  }
  return requests
}
function restoreHttp() { globalThis.window = originalWindow; globalThis.fetch = originalFetch }
test("a legacy route invokes the unchanged raw signer", async function () {
  status.resetPrivyBridgeStateForTests()
  let count = 0
  await ensureActiveWalletSession(raw, address, async () => { count++ })
  assert.equal(count, 1)
})
test("an active Privy route uses its selected signer without falling back or asking twice", async function (t) {
  let legacy = 0
  const requests = mockHttp({ authenticated: true, wallet: address })
  t.after(restoreHttp)
  provider.registerPrivyProvider(raw, address, async () => { throw new Error("Unexpected wallet prompt") })
  status.markPrivyBridgeActive(true)
  await ensureActiveWalletSession(raw, address, async () => { legacy++ })
  assert.equal(requests.filter((url) => url.includes("/session")).length, 1)
  assert.equal(requests.filter((url) => url.includes("/verify")).length, 0)
  assert.equal(legacy, 0)
})
test("a cleared Privy provider cannot fall back to a raw wallet after handoff", async function () {
  let legacy = 0
  provider.registerPrivyProvider(null)
  // InitializedPrivy remains the route flag; getPrivySigner is now unavailable.
  await assert.rejects(() => ensureActiveWalletSession(raw, address, async () => { legacy++ }), /selected Privy wallet/)
  assert.equal(legacy, 0)
})

test("a selected provider retains the real array-based signer and event API", async function () {
  let handler = () => {}; let signed
  const realProvider = { request: async ({ method }) => method === "eth_accounts" ? [address] : [], on: (_, cb) => { handler = cb } }
  provider.registerPrivyProvider(realProvider, address, async (msg) => { signed = msg; return "mock" })
  assert.deepEqual(await provider.getPrivyProvider().request({ method: "eth_accounts" }), [address])
  provider.getPrivyProvider().on("accountsChanged", () => {})
  assert.equal(await provider.getPrivySigner()("hello"), "mock")
  assert.equal(signed, "hello")
  assert.equal(typeof handler, "function")
})
test("one address-bound session creates exactly one SIWE signature and refresh reuses it", async function (t) {
  mockHttp(null); t.after(restoreHttp)
  status.markPrivyBridgeActive(true)
  let signatures = 0
  const sign = async () => { signatures++; return "TEST-SIGNATURE" }
  provider.registerPrivyProvider(raw, address, sign)
  const generation = beginPrivyWalletTransition()
  await Promise.all([
    createPrivyWalletSession(address, sign, generation),
    createPrivyWalletSession(address, sign, generation),
  ])
  assert.equal(signatures, 1)
  const requests = mockHttp({ authenticated: true, wallet: address })
  await ensureActiveWalletSession(raw, address, async () => {})
  assert.equal(signatures, 1)
  assert.equal(requests.filter((url) => url.includes("/verify")).length, 0)
})

test("a switched address never uses the previous provider or session", async function (t) {
  mockHttp({ authenticated: true, wallet: address }); t.after(restoreHttp)
  provider.registerPrivyProvider(raw, address, async () => "old")
  await createPrivyWalletSession(address, async () => "old", beginPrivyWalletTransition())
  const next = "0x2222222222222222222222222222222222222222"
  provider.registerPrivyProvider(null)
  await assert.rejects(() => createPrivyWalletSession(next, async () => "new", beginPrivyWalletTransition()), /selected wallet|unavailable/)
  status.markPrivyBridgeActive(false)
  await assert.rejects(() => ensureActiveWalletSession(raw, next, async () => { throw new Error("must never use legacy provider") }), /selected Privy wallet/)
})

test("A-B-A: an old async verification cannot save its token or activate its signer", async function (t) {
  const requests = mockHttp(null); t.after(restoreHttp)
  let releaseVerification
  let verified = 0
  globalThis.fetch = async (url, init) => {
    requests.push(url)
    const pathname = new URL(url, "https://bushidotoadz.world").pathname
    if (pathname.endsWith("/session")) return Response.json(init?.method === "DELETE" ? { success: true } : { authenticated: false })
    if (pathname.endsWith("/nonce")) return Response.json({ nonce: "TEST-NONCE" })
    if (pathname.endsWith("/verify")) { verified++; await new Promise((resolve) => { releaseVerification = resolve }); return Response.json({ sessionToken: "OLD" }) }
    throw new Error("Unexpected test request")
  }
  const oldGeneration = beginPrivyWalletTransition()
  const oldSign = async () => "old"
  provider.registerPrivyProvider(raw, address, oldSign)
  const pending = createPrivyWalletSession(address, oldSign, oldGeneration)
  while (!verified) await new Promise((resolve) => setTimeout(resolve, 1))
  provider.registerPrivyProvider(raw, address, async () => "new-instance")
  beginPrivyWalletTransition()
  releaseVerification()
  await assert.rejects(() => pending, /changed|unavailable/)
  assert.equal(window.localStorage.lastStored, undefined)
})
