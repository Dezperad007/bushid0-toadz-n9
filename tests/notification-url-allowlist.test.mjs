import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import {
  isAllowedNotificationUrl,
  allowedNotificationHosts,
  postNotificationBatch,
  deliverNotificationBatches,
  NOTIFICATION_FETCH_TIMEOUT_MS,
} from "../lib/notification-url.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")
const OK_URL = "https://api.farcaster.xyz/v1/frame-notifications"
const payload = { notificationId: "n1", title: "t", body: "b", targetUrl: "https://bushidotoadz.world/" }
const okResponse = (tokens) =>
  new Response(JSON.stringify({ result: { successfulTokens: tokens, invalidTokens: [], rateLimitedTokens: [] } }), { status: 200 })

test("M-1: only https notification urls on known hosts are allowed", () => {
  for (const good of [OK_URL, "https://api.warpcast.com/v1/frame-notifications", "https://api.neynar.com/x", "https://API.FARCASTER.XYZ/v1/x"]) {
    assert.equal(isAllowedNotificationUrl(good), true, good)
  }
  for (const bad of [
    "http://api.farcaster.xyz/v1/frame-notifications",
    "https://api.farcaster.xyz.evil.example/x",
    "https://evil.example/api.farcaster.xyz",
    "https://user:pw@api.farcaster.xyz/x",
    "https://api.farcaster.xyz:8443/x",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/x",
    "file:///etc/passwd",
    "",
    null,
    42,
    "https://api.farcaster.xyz/" + "a".repeat(1100),
  ]) {
    assert.equal(isAllowedNotificationUrl(bad), false, String(bad).slice(0, 60))
  }
})

test("M-1: extra hosts can be added by env without a code change, junk is ignored", () => {
  const hosts = allowedNotificationHosts("notify.base.example, ,not a host,  ")
  assert.ok(hosts.has("notify.base.example"))
  assert.ok(hosts.has("api.farcaster.xyz"))
  assert.equal(hosts.has("not a host"), false)
})

test("M-1: the batch POST re-validates the host at send time and never calls fetch for a bad host", async () => {
  let called = 0
  const fetchImpl = async () => (called++, okResponse([]))
  await assert.rejects(postNotificationBatch("https://evil.example/hook", ["a"], payload, { fetchImpl }), /not allowed/)
  assert.equal(called, 0)
})

test("M-1: a slow notification server is aborted after the timeout", async () => {
  const fetchImpl = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))
    })
  const started = Date.now()
  await assert.rejects(postNotificationBatch(OK_URL, ["a"], payload, { fetchImpl, timeoutMs: 50 }), /timeout after 50ms/)
  assert.ok(Date.now() - started < 2000)
  assert.equal(NOTIFICATION_FETCH_TIMEOUT_MS, 5000)
})

test("M-1: one failing or hanging batch does not stop the rest, disallowed rows are skipped", async () => {
  const seen = []
  const fetchImpl = async (url, init) => {
    seen.push(url)
    if (url.includes("neynar")) throw new Error("boom")
    if (url.includes("warpcast"))
      return new Promise((_r, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("x"), { name: "AbortError" }))))
    return okResponse(JSON.parse(init.body).tokens)
  }
  const rows = [
    { url: "https://api.neynar.com/n", token: "n1" },
    { url: "https://api.warpcast.com/w", token: "w1" },
    { url: "https://evil.example/e", token: "e1" },
    ...Array.from({ length: 150 }, (_, i) => ({ url: OK_URL, token: `f${i}` })),
  ]
  const r = await deliverNotificationBatches(rows, payload, { fetchImpl, timeoutMs: 50 })
  assert.equal(r.skipped, 1)
  assert.equal(seen.includes("https://evil.example/e"), false)
  assert.equal(r.attempted, 152)
  assert.equal(r.successful, 150) // two farcaster batches (100 + 50) still delivered
  assert.equal(r.errors.length, 3) // skipped notice + boom + timeout
})

test("M-1: save-notification-token validates url and appFid before the upsert", async () => {
  const src = await read("app/api/save-notification-token/route.ts")
  const check = src.indexOf("isAllowedNotificationUrl(url)")
  const fidCheck = src.indexOf("KNOWN_NOTIFICATION_APP_FIDS.has(")
  const upsert = src.indexOf(".upsert(")
  assert.ok(check !== -1 && check < upsert)
  assert.ok(fidCheck !== -1 && fidCheck < upsert)
  const sender = await read("lib/base-app-notifications.ts")
  assert.match(sender, /deliverNotificationBatches\(/)
  assert.doesNotMatch(sender, /await fetch\(url/)
})
