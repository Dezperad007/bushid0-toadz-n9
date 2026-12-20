import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { shouldFailClosed, FAIL_CLOSED_PREFIXES } from "../lib/rate-limit-policy.ts"
import { sharedRateLimitDetailed, sharedRateLimit } from "../lib/rate-limit.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

test("M-6: only state-changing calls on sensitive routes fail closed", () => {
  for (const p of ["/api/auth/claim", "/api/auth/siwe/verify", "/api/auth/points", "/api/share-claim", "/api/save-notification-token", "/api/toad-agent", "/api/game-stats"]) {
    assert.equal(shouldFailClosed(p, "POST"), true, p)
    assert.equal(shouldFailClosed(p, "GET"), false, p)
  }
  for (const p of ["/api/leaderboard", "/api/swap/route-quote", "/api/auth/claimx", "/api/coinbase-rpc", "/api/daily-notifications"]) {
    assert.equal(shouldFailClosed(p, "POST"), false, p)
  }
  assert.equal(FAIL_CLOSED_PREFIXES.length, 7)
})

test("M-6: shared limiter distinguishes unconfigured from unavailable", async () => {
  const saved = { u: process.env.SUPABASE_URL, n: process.env.NEXT_PUBLIC_SUPABASE_URL, k: process.env.SUPABASE_SERVICE_ROLE_KEY, f: globalThis.fetch }
  try {
    delete process.env.SUPABASE_URL
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    assert.deepEqual(await sharedRateLimitDetailed("k", 1, 1000), { kind: "unconfigured" })

    process.env.SUPABASE_URL = "https://db.invalid"
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-not-a-real-key"
    globalThis.fetch = async () => { throw new Error("down") }
    assert.deepEqual(await sharedRateLimitDetailed("k", 1, 1000), { kind: "unavailable" })
    assert.equal(await sharedRateLimit("k", 1, 1000), null) // legacy wrapper still fails open

    globalThis.fetch = async () => new Response("err", { status: 500 })
    assert.deepEqual(await sharedRateLimitDetailed("k", 1, 1000), { kind: "unavailable" })

    globalThis.fetch = async () => new Response(JSON.stringify([{ allowed: false, hits: 3, reset_at: new Date(Date.now() + 1000).toISOString() }]), { status: 200 })
    const r = await sharedRateLimitDetailed("k", 2, 1000)
    assert.equal(r.kind, "result")
    assert.equal(r.result.ok, false)
  } finally {
    for (const [k, v] of [["SUPABASE_URL", saved.u], ["NEXT_PUBLIC_SUPABASE_URL", saved.n], ["SUPABASE_SERVICE_ROLE_KEY", saved.k]]) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    globalThis.fetch = saved.f
  }
})

test("M-6: middleware returns 503 only when the store is unavailable on a fail-closed route", async () => {
  const src = await read("middleware.ts")
  assert.match(src, /shouldFailClosed\(pathname, request\.method\)/)
  assert.match(src, /shared\.kind === "unavailable" && strict/)
  assert.match(src, /status: 503/)
})

test("H-1: module-level Supabase clients tolerate a missing service-role key (Preview builds)", async () => {
  const { serviceRoleKey, MISSING_SERVICE_ROLE_KEY_PLACEHOLDER } = await import("../lib/supabase-service-key.ts")
  const saved = process.env.SUPABASE_SERVICE_ROLE_KEY
  try {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    assert.equal(serviceRoleKey(), MISSING_SERVICE_ROLE_KEY_PLACEHOLDER)
    process.env.SUPABASE_SERVICE_ROLE_KEY = "x"
    assert.equal(serviceRoleKey(), "x")
  } finally {
    if (saved === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
    else process.env.SUPABASE_SERVICE_ROLE_KEY = saved
  }
  const { execSync } = await import("node:child_process")
  const hits = execSync("grep -rn 'SUPABASE_SERVICE_ROLE_KEY!' app lib || true", { cwd: new URL("..", import.meta.url) }).toString().trim().split("\n").filter(Boolean)
  // Only request-time (inside a handler) reads may remain.
  for (const h of hits) assert.match(h, /^\S+:\d+:\s{2,}/, h)
})
