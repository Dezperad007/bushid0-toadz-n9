/** 9 AM New York across DST, and same-wallet session reuse (mocked HTTP; no real keys). */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-sched-${process.pid}`)
const fixture = join(root, "node_modules/.cache-sched-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `
export * as schedule from "test-root/lib/notification-schedule";
export * as siwe from "test-root/lib/siwe-core";
export * as authFetch from "test-root/lib/auth-fetch";
`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`, "--external:next/server", `--outfile=${fixture}`,
  '--tsconfig-raw={"compilerOptions":{"verbatimModuleSyntax":true}}', "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)

// Minimal browser globals for auth-fetch / siwe-core.
function storage() { const m = new Map(); return { getItem: (k) => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() } }
globalThis.window = { localStorage: storage(), sessionStorage: storage(), location: { hostname: "bushidotoadz.world", origin: "https://bushidotoadz.world" } }
globalThis.localStorage = window.localStorage

const { schedule, siwe, authFetch } = createRequire(import.meta.url)(fixture)
rmSync(out, { recursive: true, force: true })
rmSync(fixture, { force: true })

test("exactly one of the 13:00/14:00 UTC runs is 9 AM in New York, every day including DST switch days", () => {
  const days = ["2026-01-15", "2026-03-07", "2026-03-08", "2026-03-09", "2026-07-04", "2026-10-31", "2026-11-01", "2026-11-02", "2026-12-25"]
  for (const d of days) {
    // Hobby cron may fire anywhere within the scheduled hour.
    for (const minute of ["00", "30", "59"]) {
      const at13 = schedule.isEasternSendHour(new Date(`${d}T13:${minute}:00Z`))
      const at14 = schedule.isEasternSendHour(new Date(`${d}T14:${minute}:00Z`))
      assert.equal(Number(at13) + Number(at14), 1, `${d} :${minute} -> 13h=${at13} 14h=${at14}`)
    }
  }
  assert.equal(schedule.isEasternSendHour(new Date("2026-07-04T13:05:00Z")), true) // 9:05 EDT
  assert.equal(schedule.isEasternSendHour(new Date("2026-12-25T14:05:00Z")), true) // 9:05 EST
})

// Fake server: a token is "valid" if it is in this set; session reflects the header token.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url")
const tokenFor = (addr, exp = Math.floor(Date.now() / 1000) + 3600) => `${b64({ a: addr.toLowerCase(), exp })}.sig`
const valid = new Set()
let signatures = 0
globalThis.fetch = async (url, init = {}) => {
  const h = new Headers(init.headers)
  if (String(url).includes("/api/auth/siwe/session")) {
    const t = h.get("x-wallet-session")
    if (init.method === "DELETE") return Response.json({ success: true })
    if (t && valid.has(t)) return Response.json({ authenticated: true, wallet: authFetch.decodeWalletSessionToken(t).address })
    return Response.json({ authenticated: false })
  }
  if (String(url).includes("/api/auth/siwe/nonce")) return Response.json({ nonce: "n" + Math.random() })
  if (String(url).includes("/api/auth/siwe/verify")) {
    signatures++
    const addr = JSON.parse(init.body).message.address
    const t = tokenFor(addr); valid.add(t)
    return Response.json({ success: true, sessionToken: t })
  }
  throw new Error("unexpected fetch " + url)
}
const A = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const B = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
const provider = { request: async ({ method }) => method === "eth_accounts" ? [A, B] : "0xsig" }

test("switching A -> B -> A and disconnect/reconnect A reuse A's session; only a new wallet signs", async () => {
  await siwe.legacyEnsureWalletSession(provider, A)
  assert.equal(signatures, 1, "first sign-in for A")
  authFetch.clearWalletSessionToken() // switching away (what the bridge does)
  await siwe.legacyEnsureWalletSession(provider, B)
  assert.equal(signatures, 2, "B is a new wallet -> one signature")
  authFetch.clearWalletSessionToken()
  await siwe.legacyEnsureWalletSession(provider, A)
  assert.equal(signatures, 2, "back to A -> no new signature")
  assert.equal(await siwe.hasWalletSession(A), true)
  await siwe.clearWalletSession() // disconnect
  assert.equal(await siwe.hasWalletSession(A), true, "reconnecting A restores its cached session")
  assert.equal(signatures, 2)
  assert.equal(await siwe.hasWalletSession("0xcccccccccccccccccccccccccccccccccccccccc"), false, "a different wallet never matches")
})

test("a cached session the server no longer accepts is dropped and requires a fresh signature", async () => {
  for (const t of [...valid]) valid.delete(t) // e.g. secret rotated
  authFetch.clearWalletSessionToken()
  assert.equal(await siwe.hasWalletSession(A), false)
  const before = signatures
  await siwe.legacyEnsureWalletSession(provider, A)
  assert.equal(signatures, before + 1)
})

test("expired cached tokens are ignored", () => {
  authFetch.storeWalletSessionToken(tokenFor(B, Math.floor(Date.now() / 1000) - 10))
  authFetch.clearWalletSessionToken()
  assert.equal(authFetch.restoreWalletSessionToken(B), false)
})
