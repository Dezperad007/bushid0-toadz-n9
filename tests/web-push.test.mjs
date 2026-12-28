/** Web Push: validation, bounded fan-out, 404/410 cleanup, cron wiring, SW and RLS (all mocked; no network). */
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = resolve(tmpdir(), `bushido-webpush-${process.pid}`)
const fixture = join(root, "node_modules/.cache-webpush-fixture.cjs")
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "fixture.ts"), `
export * as shared from "test-root/lib/web-push-shared";
export * as server from "test-root/lib/web-push-server";
`)
writeFileSync(join(out, "empty.js"), "module.exports = {}\n")
// Fake web-push: behaviour per endpoint is driven by globalThis.__push.
writeFileSync(join(out, "fake-web-push.js"), `
module.exports = {
  setVapidDetails() { globalThis.__push.vapid = true },
  async sendNotification(sub, payload, opts) {
    const p = globalThis.__push
    p.inFlight++; p.maxInFlight = Math.max(p.maxInFlight, p.inFlight)
    await new Promise((r) => setTimeout(r, 5))
    p.inFlight--
    p.sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload), opts })
    const status = p.statusFor(sub.endpoint)
    if (status >= 400) { const e = new Error("push failed"); e.statusCode = status; throw e }
    return { statusCode: 201 }
  },
}
`)
// Fake Supabase: in-memory table with the handful of query methods the server lib uses.
writeFileSync(join(out, "fake-supabase.js"), `
function q(table) {
  const db = globalThis.__db
  const st = { op: "select", filters: [], patch: null, range: null }
  const rows = () => db[table].filter((r) => st.filters.every(([k, v]) => r[k] === v))
  const api = {
    select(cols) { st.cols = cols; return api }, order() { return api },
    range(a, b) { st.range = [a, b]; return api },
    eq(k, v) { st.filters.push([k, v]); return api },
    update(patch) { st.op = "update"; st.patch = patch; return api },
    delete() { st.op = "delete"; return api },
    then(res, rej) {
      try {
        if (st.op === "update") { rows().forEach((r) => Object.assign(r, st.patch)); return Promise.resolve({ error: null }).then(res, rej) }
        if (st.op === "delete") { const keep = new Set(rows()); db[table] = db[table].filter((r) => !keep.has(r)); return Promise.resolve({ error: null }).then(res, rej) }
        if (globalThis.__missingOrigin && String(st.cols || "").includes("origin")) {
          return Promise.resolve({ data: null, error: { code: "PGRST204", message: "Could not find the 'origin' column of 'web_push_subscriptions' in the schema cache" } }).then(res, rej)
        }
        let data = rows(); if (st.range) data = data.slice(st.range[0], st.range[1] + 1)
        return Promise.resolve({ data: data.map((r) => ({ ...r })), error: null }).then(res, rej)
      } catch (e) { return Promise.reject(e).then(res, rej) }
    },
  }
  return api
}
module.exports = { createClient: () => ({ from: q }) }
`)
const compiled = spawnSync(join(root, "node_modules/.bin/esbuild"), [
  join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=cjs",
  `--alias:test-root=${root}`, `--alias:@=${root}`,
  `--alias:server-only=${join(out, "empty.js")}`,
  `--alias:web-push=${join(out, "fake-web-push.js")}`,
  `--alias:@supabase/supabase-js=${join(out, "fake-supabase.js")}`,
  `--outfile=${fixture}`, '--tsconfig-raw={"compilerOptions":{"verbatimModuleSyntax":true}}', "--log-level=warning",
], { cwd: root, encoding: "utf8", timeout: 60000 })
if (compiled.status !== 0) throw new Error(compiled.error?.message ?? compiled.stderr)
const { shared, server } = createRequire(import.meta.url)(fixture)
const read = (p) => readFileSync(join(root, p), "utf8")

const P256 = "B" + "A".repeat(86) // 87 chars, base64url
const AUTH = "A".repeat(22)
const sub = (endpoint) => ({ endpoint, keys: { p256dh: P256, auth: AUTH } })

test("accepts real push services and rejects anything else", () => {
  for (const e of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QAbc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ]) assert.equal(shared.parsePushSubscription(sub(e)).ok, true, e)
  for (const e of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://evil.example/fcm.googleapis.com",
    "https://fcm.googleapis.com.evil.example/x",
    "https://user:pw@fcm.googleapis.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://169.254.169.254/latest",
    "not a url",
    "https://fcm.googleapis.com/" + "a".repeat(1100),
  ]) assert.equal(shared.parsePushSubscription(sub(e)).ok, false, e)
  assert.equal(shared.parsePushSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "short", auth: AUTH } }).ok, false)
  assert.equal(shared.parsePushSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: P256, auth: "bad key with spaces!!" } }).ok, false)
  assert.equal(shared.parsePushSubscription(null).ok, false)
})

test("notification taps only open our own origin", () => {
  assert.equal(shared.safeNotificationUrl("https://bushidotoadz.world/?notif=daily"), "https://bushidotoadz.world/?notif=daily")
  assert.equal(shared.safeNotificationUrl("/vault"), "https://bushidotoadz.world/vault")
  assert.equal(shared.safeNotificationUrl("https://evil.example/"), "https://bushidotoadz.world/")
  assert.equal(shared.safeNotificationUrl("javascript:alert(1)"), "https://bushidotoadz.world/")
})

test("push hosts: production allowed, vercel.app previews rejected, localhost only when opted in", () => {
  const prod = { extraHost: null }
  for (const h of ["bushidotoadz.world", "www.bushidotoadz.world", "WWW.BUSHIDOTOADZ.WORLD", "bushidotoadz.world:443"]) {
    assert.equal(shared.isAllowedPushHost(h, prod), true, h)
  }
  for (const h of [
    "bushid0toadtrackerworld-ltxvgwp2p-toadbuildguild-projects.vercel.app",
    "toadtracker.vercel.app",
    "bushid0toadtracker.vercel.app",
    "preview-abc.vercel.app",
    "vercel.app",
    "evil.example",
    "localhost",
    "127.0.0.1",
  ]) {
    assert.equal(shared.isAllowedPushHost(h, prod), false, h)
  }
  assert.equal(shared.isAllowedPushHost("localhost", { extraHost: null, allowLocalhost: true }), true)
  assert.equal(shared.isAllowedPushHost("preview.vercel.app", { extraHost: "preview.vercel.app", allowLocalhost: true }), false)
  assert.equal(shared.isPreviewPushHost("foo.vercel.app"), true)
  assert.equal(shared.isPreviewPushOrigin("https://bushid0toadtrackerworld-ltxvgwp2p-toadbuildguild-projects.vercel.app"), true)
  assert.equal(shared.isPreviewPushOrigin("https://bushidotoadz.world"), false)
  assert.equal(shared.isPreviewPushOrigin(null), false)
})

test("subscribe origin resolver rejects preview Origin/Referer/Host/body and accepts production", () => {
  const prod = { allowLocalhost: false, extraHost: null }
  assert.deepEqual(
    shared.resolvePushSubscribeOrigin({ originHeader: "https://bushidotoadz.world", host: "bushidotoadz.world", ...prod }),
    { ok: true, origin: "https://bushidotoadz.world", host: "bushidotoadz.world" },
  )
  assert.equal(shared.resolvePushSubscribeOrigin({ originHeader: "https://www.bushidotoadz.world", host: "www.bushidotoadz.world", ...prod }).ok, true)
  const preview = "https://bushid0toadtrackerworld-ltxvgwp2p-toadbuildguild-projects.vercel.app"
  assert.equal(shared.resolvePushSubscribeOrigin({ originHeader: preview, host: "bushidotoadz.world", ...prod }).ok, false)
  assert.equal(shared.resolvePushSubscribeOrigin({ originHeader: "https://bushidotoadz.world", host: "preview.vercel.app", ...prod }).ok, false)
  assert.equal(shared.resolvePushSubscribeOrigin({ referer: `${preview}/`, host: "bushidotoadz.world", ...prod }).ok, false)
  assert.equal(shared.resolvePushSubscribeOrigin({ originHeader: "https://bushidotoadz.world", host: "bushidotoadz.world", bodyOrigin: preview, ...prod }).ok, false)
  assert.equal(shared.resolvePushSubscribeOrigin({ host: "localhost:3000", allowLocalhost: false, extraHost: null }).ok, false)
  assert.equal(shared.resolvePushSubscribeOrigin({ host: "localhost:3000", allowLocalhost: true, extraHost: null }).ok, true)
})

test("opt-in card shows once, only in a capable browser outside the mini app", () => {
  const base = { supported: true, inMiniApp: false, permission: "default", dismissed: false, iosNeedsInstall: false }
  assert.equal(shared.shouldShowPushPrompt(base), true)
  assert.equal(shared.shouldShowPushPrompt({ ...base, inMiniApp: true }), false)
  assert.equal(shared.shouldShowPushPrompt({ ...base, dismissed: true }), false)
  assert.equal(shared.shouldShowPushPrompt({ ...base, permission: "granted" }), false)
  assert.equal(shared.shouldShowPushPrompt({ ...base, permission: "denied" }), false)
  assert.equal(shared.shouldShowPushPrompt({ ...base, iosNeedsInstall: true }), false)
  assert.equal(shared.shouldShowPushPrompt({ ...base, supported: false }), false)
})

test("platform labels", () => {
  assert.equal(shared.platformFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), "ios")
  assert.equal(shared.platformFromUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8)"), "android")
  assert.equal(shared.platformFromUserAgent("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)"), "chromeos")
  assert.equal(shared.platformFromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows")
  assert.equal(shared.platformFromUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)"), "mac")
})

test("daily fan-out: bounded concurrency, 404/410 deleted, other errors counted, same payload", async () => {
  process.env.VAPID_PUBLIC_KEY = "test-public"
  process.env.VAPID_PRIVATE_KEY = "test-private"
  process.env.SUPABASE_URL = "https://db.test"
  process.env.SUPABASE_SERVICE_ROLE_KEY = "svc"
  const rows = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, endpoint: `https://fcm.googleapis.com/fcm/send/${i}`, p256dh: P256, auth: AUTH, failure_count: i === 5 ? 2 : 0 }))
  globalThis.__db = { web_push_subscriptions: rows }
  globalThis.__push = {
    inFlight: 0, maxInFlight: 0, sent: [],
    statusFor: (ep) => (ep.endsWith("/3") ? 410 : ep.endsWith("/4") ? 404 : ep.endsWith("/5") ? 500 : 201),
  }
  const r = await server.sendDailyWebPush(
    { title: "Morning lore", body: "Stay patient.", url: "https://bushidotoadz.world/?notif=daily&m=2&d=1", tag: "bt-daily-2026-11-20" },
    Date.now() + 30_000,
    8,
  )
  assert.equal(r.configured, true)
  assert.equal(r.audience, 40)
  assert.equal(r.sent, 37)
  assert.equal(r.removed, 2)
  assert.equal(r.failed, 1)
  assert.ok(globalThis.__push.maxInFlight <= 8, `max in flight ${globalThis.__push.maxInFlight}`)
  const left = globalThis.__db.web_push_subscriptions
  assert.equal(left.length, 38, "410 and 404 rows deleted")
  assert.equal(left.find((x) => x.id === 6).failure_count, 3, "500 increments failure_count")
  assert.ok(left.find((x) => x.id === 1).last_success_at, "success stamps last_success_at")
  const p = globalThis.__push.sent[0]
  assert.equal(p.payload.title, "Morning lore")
  assert.equal(p.payload.body, "Stay patient.")
  assert.equal(p.payload.url, "https://bushidotoadz.world/?notif=daily&m=2&d=1")
  assert.equal(p.opts.topic, "daily")
})

test("daily fan-out skips rows tagged with a preview origin and still sends legacy null-origin rows", async () => {
  globalThis.__missingOrigin = false
  globalThis.__db = {
    web_push_subscriptions: [
      { id: 1, endpoint: "https://fcm.googleapis.com/legacy", p256dh: P256, auth: AUTH, failure_count: 0, origin: null },
      { id: 2, endpoint: "https://fcm.googleapis.com/prod", p256dh: P256, auth: AUTH, failure_count: 0, origin: "https://bushidotoadz.world" },
      { id: 3, endpoint: "https://fcm.googleapis.com/preview", p256dh: P256, auth: AUTH, failure_count: 0, origin: "https://bushid0toadtrackerworld-ltxvgwp2p-toadbuildguild-projects.vercel.app" },
    ],
  }
  globalThis.__push = { inFlight: 0, maxInFlight: 0, sent: [], statusFor: () => 201 }
  const r = await server.sendDailyWebPush({ title: "t", body: "b", url: "https://bushidotoadz.world/", tag: "x" }, Date.now() + 5_000)
  assert.equal(r.audience, 2)
  assert.equal(r.sent, 2)
  assert.deepEqual(globalThis.__push.sent.map((s) => s.endpoint).sort(), [
    "https://fcm.googleapis.com/legacy",
    "https://fcm.googleapis.com/prod",
  ])
})

test("daily fan-out still loads subscriptions when the origin column is not migrated yet", async () => {
  globalThis.__missingOrigin = true
  globalThis.__db = { web_push_subscriptions: [{ id: 1, endpoint: "https://fcm.googleapis.com/x", p256dh: P256, auth: AUTH, failure_count: 0 }] }
  globalThis.__push = { inFlight: 0, maxInFlight: 0, sent: [], statusFor: () => 201 }
  const r = await server.sendDailyWebPush({ title: "t", body: "b", url: "https://bushidotoadz.world/", tag: "x" }, Date.now() + 5_000)
  globalThis.__missingOrigin = false
  assert.equal(r.sent, 1)
  assert.equal(r.audience, 1)
})

test("daily fan-out stops starting sends after the deadline", async () => {
  globalThis.__db = { web_push_subscriptions: [{ id: 1, endpoint: "https://fcm.googleapis.com/x", p256dh: P256, auth: AUTH, failure_count: 0 }] }
  globalThis.__push = { inFlight: 0, maxInFlight: 0, sent: [], statusFor: () => 201 }
  const r = await server.sendDailyWebPush({ title: "t", body: "b", url: "https://bushidotoadz.world/", tag: "x" }, Date.now() - 1)
  assert.equal(r.sent, 0)
  assert.equal(r.skipped, 1)
  assert.equal(globalThis.__push.sent.length, 0)
})

test("cron route: web push runs after Neynar and the 9 AM gate, dedupe and auth are untouched", () => {
  const route = read("app/api/daily-notifications/route.ts")
  const iAuth = route.indexOf("authorizeNotificationSender(request)")
  const iGate = route.indexOf("isEasternSendHour(now)")
  const iDedupe = route.indexOf("await hasRunToday(dayKey)")
  const iNeynar = route.indexOf("sendViaNeynar(message.title")
  const iPush = route.indexOf("sendDailyWebPush(")
  const iLog = route.indexOf("await appendRun(run)")
  assert.ok(iAuth > 0 && iAuth < iGate && iGate < iDedupe && iDedupe < iNeynar && iNeynar < iPush && iPush < iLog)
  assert.match(route, /title: message\.title, body: message\.body, url: targetUrl/)
  assert.match(route, /export const maxDuration = 60/)
  assert.match(route, /run\.webPush = \{/)
  // Dedupe rule unchanged (web push does not affect hasRunToday).
  assert.match(read("lib/notification-run-log.ts"), /r\.neynar\.ok \|\| r\.baseTokens\.successful > 0\)\)/)
})

test("service worker handles push and notificationclick and only opens our origin", () => {
  const sw = read("public/sw.js")
  assert.match(sw, /addEventListener\("push"/)
  assert.match(sw, /addEventListener\("notificationclick"/)
  assert.match(sw, /openWindow\(target\)/)
  assert.match(sw, /https:\/\/bushidotoadz\.world\//)
  assert.doesNotMatch(sw, /addEventListener\("fetch"/, "no fetch handler: never intercepts Privy/wallet traffic")
})

test("table is server-only (RLS on, no policies, no anon grants)", () => {
  const sql = read("supabase/migrations/20261119_web_push_subscriptions.sql")
  assert.match(sql, /enable row level security/)
  assert.doesNotMatch(sql, /create policy/i)
  assert.match(sql, /revoke all on table public\.web_push_subscriptions from anon, authenticated/)
  assert.match(sql, /endpoint text not null unique/)
  const originSql = read("supabase/migrations/20261228_web_push_subscription_origin.sql")
  assert.match(originSql, /alter table if exists public\.web_push_subscriptions add column if not exists origin text/)
})

test("client and subscribe route refuse preview hosts", () => {
  const client = read("lib/web-push-client.ts")
  assert.match(client, /isPushHostAllowed/)
  assert.match(client, /origin: window\.location\.origin/)
  const route = read("app/api/web-push/subscribe/route.ts")
  assert.match(route, /resolvePushSubscribeOrigin/)
  assert.match(route, /origin: resolved\.origin/)
  assert.match(route, /isMissingOriginColumn/)
})

test("routes are rate limited and the test path needs the subscription's own secret", () => {
  const mw = read("middleware.ts")
  assert.match(mw, /\["\/api\/web-push\/test", 3\]/)
  assert.match(mw, /\["\/api\/web-push", 10\]/)
  assert.ok(mw.indexOf('"/api/web-push/test"') < mw.indexOf('["/api/web-push", 10]'), "specific prefix first")
  const t = read("app/api/web-push/test/route.ts")
  assert.match(t, /\.eq\("endpoint", parsed\.value\.endpoint\)\s*\n\s*\.eq\("auth", parsed\.value\.auth\)/)
  assert.doesNotMatch(t, /sendDailyWebPush/)
  const u = read("app/api/web-push/unsubscribe/route.ts")
  assert.match(u, /\.eq\("auth", parsed\.value\.auth\)/)
})

test("opt-in copy follows the style rules", () => {
  const copy = ["components/push/web-push-prompt.tsx", "components/push/web-push-toggle.tsx", "app/api/web-push/test/route.ts", "public/sw.js"].map(read).join("\n")
  assert.doesNotMatch(copy, /tracker|\bdice\b|\broll(s|ed|ing)?\b|🎲/i)
  assert.doesNotMatch(copy, /purple|#8A63D2|violet/i)
  assert.match(read("components/push/web-push-prompt.tsx"), /#e0b23a/)
  assert.match(read("components/push/web-push-prompt.tsx"), /#001F3F/)
})
