/** Route-level regression tests. Database and chain access are mocked; signatures are real EOA signatures. */
import test, { beforeEach, after } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import vm from "node:vm"

const root = fileURLToPath(new URL("..", import.meta.url))
const require = createRequire(import.meta.url)
const ts = require("typescript")
const { Wallet } = require("ethers")
const { verifyMessage } = require("viem")

// Deterministic, test-only keys.
const wallet = new Wallet("0x" + "11".repeat(32))
const other = new Wallet("0x" + "22".repeat(32))
let state

function reset() {
  const address = wallet.address.toLowerCase()
  state = {
    identity: { kind: "wallet", fid: 123, wallet: address },
    calls: [],
    writes: [],
    logs: [],
    tables: {
      auth_signatures: [],
      user_profiles: [{
        id: "profile-1", fid: 123, wallet_address: address,
        wallet_address_verified: true, is_primary: true,
        display_name: "Old name", pfp_url: "https://example.com/old.png",
      }],
      user_leaderboard: [],
      user_points: [],
      user_activities: [],
    },
  }
  state.tables.user_leaderboard.push({ wallet_address: address })
}

function from(table) {
  state.calls.push(table)
  let filters = []
  let op = "select"
  let payload
  let executed = false
  let result
  function execute() {
    if (executed) return result
    executed = true
    const rows = state.tables[table] ?? (state.tables[table] = [])
    const matches = rows.filter(row => filters.every(([key, value]) => row[key] === value ||
      (key === "wallet_address" && typeof row[key] === "string" && row[key].toLowerCase() === String(value).toLowerCase())))
    if (op === "insert") {
      const incoming = Array.isArray(payload) ? payload : [payload]
      if (table === "auth_signatures" && incoming.some(r => rows.some(x => x.nonce === r.nonce))) {
        return result = { data: null, error: { code: "23505" } }
      }
      for (const r of incoming) rows.push({ id: "new-" + rows.length, ...r })
      state.writes.push({ table, op, payload })
      result = { data: incoming, error: null }
    } else if (op === "update") {
      for (const r of matches) Object.assign(r, payload)
      state.writes.push({ table, op, payload })
      result = { data: matches, error: null }
    } else {
      result = { data: matches, error: null }
    }
    return result
  }
  const q = {
    select() { return q },
    eq(k, v) { filters.push([k, v]); return q },
    ilike(k, v) { filters.push([k, v]); return q },
    in() { return q },
    order() { return q },
    limit() { return q },
    update(v) { op = "update"; payload = v; return q },
    insert(v) { op = "insert"; payload = v; return q },
    upsert(v) { op = "insert"; payload = v; return q },
    async single() {
      const r = execute()
      if (r.error) return r
      const data = r.data?.[0] ?? null
      return { data, error: data ? null : { code: "PGRST116" } }
    },
    async maybeSingle() {
      const r = execute()
      return { data: r.data?.[0] ?? null, error: r.error }
    },
    then(ok, bad) { return Promise.resolve().then(execute).then(ok, bad) },
  }
  return q
}
const db = { from }

const mocks = {
  "@/lib/supabase-server": { supabaseServiceRole: db },
  "@/lib/database": { supabase: db },
  "@supabase/supabase-js": { createClient: () => db },
  "@/lib/verified-identity": { getVerifiedIdentity: async () => state.identity },
  "@/lib/resolve-wallet-fid": { resolveWalletFid: async () => 123 },
  viem: {
    http: () => null,
    createPublicClient: () => ({
      verifyMessage: async (args) => {
        try { return await verifyMessage(args) } catch { return false }
      },
    }),
  },
}

const cache = new Map()
function load(path) {
  const candidates = [path, path + ".ts", path + ".tsx", resolve(path, "index.ts")]
  const file = candidates.find(p => existsSync(p) && /\.(ts|tsx)$/.test(p))
  if (!file) throw new Error("Cannot load " + path)
  if (cache.has(file)) return cache.get(file).exports
  const mod = { exports: {} }
  cache.set(file, mod)
  const source = readFileSync(file, "utf8")
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    fileName: file,
  }).outputText
  const localRequire = (name) => {
    if (Object.hasOwn(mocks, name) && mocks[name]) return mocks[name]
    if (name.startsWith("@/")) return load(resolve(root, name.slice(2)))
    if (name.startsWith(".")) return load(resolve(dirname(file), name))
    return require(name)
  }
  const quietConsole = { ...console, error: (...args) => state.logs.push(args), warn: (...args) => state.logs.push(args) }
  const fn = vm.runInThisContext("(function(require,module,exports,console){" + js + "\n})", { filename: file })
  fn(localRequire, mod, mod.exports, quietConsole)
  return mod.exports
}

// siwe-core imports browser helpers; provide inert versions for server-side formatting.
mocks["@/lib/auth-fetch"] = {}
mocks["@/lib/privy/session-dispatch"] = {}

const previousSecret = process.env.SESSION_SECRET
process.env.SESSION_SECRET = "test-only-session-secret-at-least-32-characters"
after(() => {
  if (previousSecret === undefined) delete process.env.SESSION_SECRET
  else process.env.SESSION_SECRET = previousSecret
})

const siwe = load(resolve(root, "app/api/auth/siwe/verify/route"))
const profile = load(resolve(root, "app/api/update-profile/route"))
const { formatSIWEMessage } = load(resolve(root, "lib/siwe-core"))

beforeEach(reset)

function message(overrides = {}) {
  const now = Date.now()
  return {
    domain: "bushidotoadz.world",
    address: wallet.address,
    statement: "Sign in to Bushido Toadz and claim elemental tokens.",
    uri: "https://bushidotoadz.world",
    version: "1",
    chainId: 8453,
    nonce: "testnonce123456",
    issuedAt: new Date(now).toISOString(),
    expirationTime: new Date(now + 5 * 60 * 1000).toISOString(),
    ...overrides,
  }
}
async function signed(overrides = {}, signer = wallet) {
  const m = message(overrides)
  return { message: m, signature: await signer.signMessage(formatSIWEMessage(m)) }
}
async function call(route, body, raw = false) {
  const res = await route.POST(new Request("https://bushidotoadz.world/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ? body : JSON.stringify(body),
  }))
  return { status: res.status, body: await res.json(), res }
}
function noSideEffects() {
  assert.equal(state.calls.length, 0, "invalid input should be rejected before database access")
  assert.equal(state.logs.length, 0, "invalid input should not produce an unexpected server error")
}

test("SIWE: missing address, reproduced from production, returns 400 instead of 500", async () => {
  const p = await signed()
  delete p.message.address
  const r = await call(siwe, p)
  assert.equal(r.status, 400)
  assert.match(r.body.error, /Missing wallet address/)
  assert.equal(r.res.cookies.get("bt_wallet_session"), undefined)
  noSideEffects()
})

test("SIWE: malformed bodies and field types return helpful 400 responses", async () => {
  const p = await signed()
  const cases = [
    [null, /JSON object/],
    [[], /JSON object/],
    ["text", /JSON object/],
    [{ signature: p.signature }, /Missing message or signature/],
    [{ message: p.message }, /Missing message or signature/],
    [{ message: 42, signature: p.signature }, /Invalid sign-in message/],
    [{ message: [p.message], signature: p.signature }, /Invalid sign-in message/],
    [{ message: "not a SIWE message", signature: p.signature }, /Invalid sign-in message/],
    [{ message: p.message, signature: { value: p.signature } }, /Signature must be/],
    ...[null, "", 123, [], {}, "%", "0x123"].map(address => [
      { message: { ...p.message, address }, signature: p.signature }, /wallet address/i,
    ]),
    ...["domain", "uri", "version", "nonce", "issuedAt", "statement"].map(field => [
      { message: { ...p.message, [field]: { bad: true } }, signature: p.signature }, new RegExp(field),
    ]),
    [{ message: { ...p.message, issuedAt: "invalid" }, signature: p.signature }, /issuedAt/],
    [{ message: { ...p.message, expirationTime: "invalid" }, signature: p.signature }, /expirationTime/],
    [{ message: { ...p.message, expirationTime: 123 }, signature: p.signature }, /expirationTime/],
    [{ message: { ...p.message, chainId: "8453" }, signature: p.signature }, /chainId/],
    [{ message: { ...p.message, nonce: "short" }, signature: p.signature }, /nonce/i],
    [{ ...p, siweMessage: p.message, siweSignature: p.signature }, /Ambiguous/],
  ]
  for (const [body, error] of cases) {
    reset()
    const r = await call(siwe, body)
    assert.equal(r.status, 400, JSON.stringify(body))
    assert.match(r.body.error, error, JSON.stringify(body))
    assert.equal(r.res.cookies.getAll().length, 0)
    noSideEffects()
  }
  reset()
  assert.equal((await call(siwe, "{bad", true)).status, 400)
  noSideEffects()
})

test("SIWE: existing object payloads and supported equivalent formats sign in", async () => {
  for (const kind of ["object", "lowercase", "text", "multiline", "alias", "unprefixed", "no-expiration", "null-expiration"]) {
    reset()
    let p = await signed(kind === "lowercase" ? { address: wallet.address.toLowerCase() } :
      kind === "multiline" ? { statement: "First line\nSecond line" } : {})
    if (kind === "no-expiration" || kind === "null-expiration") {
      delete p.message.expirationTime
      p.signature = await wallet.signMessage(formatSIWEMessage(p.message))
      if (kind === "null-expiration") p.message.expirationTime = null
    }
    const original = formatSIWEMessage({ ...p.message, expirationTime: p.message.expirationTime || undefined })
    if (kind === "text" || kind === "multiline") p = { message: original, signature: p.signature }
    if (kind === "alias") p = { siweMessage: p.message, siweSignature: p.signature }
    if (kind === "unprefixed") p.signature = p.signature.slice(2)
    const r = await call(siwe, p)
    assert.equal(r.status, 200, kind + ": " + JSON.stringify(r.body))
    assert.equal(r.body.user.wallet_address, wallet.address.toLowerCase())
    assert.ok(r.body.sessionToken)
    assert.equal(r.res.cookies.getAll().length, 1)
    assert.equal(state.tables.auth_signatures[0].message, original, kind)
    const replay = await call(siwe, p)
    assert.equal(replay.status, 400, kind)
    assert.match(replay.body.error, /Nonce has already been used/)
  }
})

test("SIWE: signature, nonce, domain, chain, expiry, freshness and blocklist checks remain enforced", async () => {
  const cases = [
    [await signed({}, other), 400, /Signature verification failed/],
    [await signed({ domain: "evil.example" }), 400, /domain mismatch/],
    [await signed({ chainId: 1 }), 400, /chain mismatch/],
    [await signed({ expirationTime: new Date(Date.now() - 1000).toISOString() }), 400, /expired/],
    [await signed({ issuedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString() }), 400, /stale/],
    [await signed({ issuedAt: new Date(Date.now() + 2 * 60 * 1000).toISOString() }), 400, /stale/],
    [await signed({ address: "0x277c74f45724945b2066f305fcb5a609312390e2" }), 403, /not authorized/],
  ]
  const tampered = await signed()
  tampered.message.address = other.address
  cases.push([tampered, 400, /Signature verification failed/])

  for (const [p, status, error] of cases) {
    for (const asText of [false, true]) {
      reset()
      const body = asText ? { message: formatSIWEMessage(p.message), signature: p.signature } : p
      const r = await call(siwe, body)
      assert.equal(r.status, status, JSON.stringify(r.body))
      assert.match(r.body.error, error)
      assert.equal(state.writes.length, 0)
      assert.equal(r.res.cookies.getAll().length, 0)
    }
  }

  reset()
  const p = await signed()
  state.tables.auth_signatures.push({ nonce: p.message.nonce })
  const reused = await call(siwe, { message: formatSIWEMessage(p.message), signature: p.signature })
  assert.equal(reused.status, 400)
  assert.match(reused.body.error, /Nonce has already been used/)
  assert.equal(state.writes.length, 0)

  reset()
  const extra = await call(siwe, { message: formatSIWEMessage(p.message) + "\nUnexpected: value", signature: p.signature })
  assert.equal(extra.status, 400)
  noSideEffects()
})

test("profile: non-text display names, reproduced from production, return 400", async () => {
  for (const displayName of [123, 0, true, false, [], ["Toad"], { name: "Toad" }]) {
    reset()
    const r = await call(profile, { displayName })
    assert.equal(r.status, 400, JSON.stringify(displayName))
    assert.equal(r.body.error, "Display name must be text")
    noSideEffects()
  }
  for (const displayName of [undefined, null, "", "   "]) {
    reset()
    const r = await call(profile, { displayName })
    assert.equal(r.status, 400)
    assert.equal(r.body.error, "Display name is required")
    noSideEffects()
  }
})

test("profile: non-text and invalid profile picture URLs return 400 without saving", async () => {
  for (const pfpUrl of [123, 0, true, false, [], {}, { url: "https://example.com/a.png" }]) {
    reset()
    const r = await call(profile, { displayName: "Toad", pfpUrl })
    assert.equal(r.status, 400, JSON.stringify(pfpUrl))
    assert.match(r.body.error, /Profile picture URL must be text/)
    noSideEffects()
  }
  for (const pfpUrl of ["not a url", "javascript:alert(1)", "ftp://example.com/a.png"]) {
    reset()
    const r = await call(profile, { displayName: "Toad", pfpUrl })
    assert.equal(r.status, 400)
    assert.equal(r.body.error, "Invalid profile picture URL")
    noSideEffects()
  }
})

test("profile: existing wallet and Farcaster payload shapes save correctly", async () => {
  for (const identity of [
    { kind: "wallet", fid: 123, wallet: wallet.address.toLowerCase() },
    { kind: "farcaster", fid: 123 },
  ]) {
    for (const [extra, expected] of [
      [{}, "https://example.com/old.png"],
      [{ pfpUrl: null }, "https://example.com/old.png"],
      [{ pfpUrl: "" }, null],
      [{ pfpUrl: "   " }, null],
      [{ pfpUrl: "  https://example.com/new.png  " }, "https://example.com/new.png"],
    ]) {
      reset()
      state.identity = identity
      const r = await call(profile, {
        fid: 999,
        walletAddress: other.address,
        displayName: "  123 🐸  ",
        ...extra,
      })
      assert.equal(r.status, 200, JSON.stringify(r.body))
      assert.equal(r.body.user.fid, 123)
      assert.equal(r.body.user.display_name, "123 🐸")
      assert.equal(state.tables.user_profiles[0].pfp_url, expected)
    }
  }
  reset()
  const long = await call(profile, { displayName: "a".repeat(60) })
  assert.equal(long.status, 200)
  assert.equal(long.body.user.display_name.length, 50)
})

test("profile: malformed bodies return 400 and authentication is still required", async () => {
  for (const body of [null, [], "text", 42, true]) {
    reset()
    const r = await call(profile, body)
    assert.equal(r.status, 400)
    assert.match(r.body.error, /JSON object/)
    noSideEffects()
  }
  reset()
  assert.equal((await call(profile, "{bad", true)).status, 400)
  noSideEffects()
  for (const body of [null, { displayName: 123 }, { displayName: "Toad" }]) {
    reset()
    state.identity = null
    const r = await call(profile, body)
    assert.equal(r.status, 401)
    assert.equal(r.body.error, "Authentication required")
    noSideEffects()
  }
})
