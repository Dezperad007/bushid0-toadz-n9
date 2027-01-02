import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { broadcastSignedTx } from "../lib/claim-broadcast.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")
const SIGNED = "0x02f8aa8221050a8401"
const HASH = "0x" + "ab".repeat(32)
const RPCS = ["https://a.example", "https://b.example", "https://c.example"]

/** Mock chain: per-RPC behaviour for sendRaw, plus a shared "landed" flag for lookups. */
function mockChain(behaviour, { landed = false, lookupDown = false } = {}) {
  const state = { landed, sends: [], lookups: 0 }
  const fetchImpl = async (url, init) => {
    const { method, params } = JSON.parse(init.body)
    if (method === "eth_getTransactionByHash") {
      state.lookups++
      if (lookupDown) throw new Error("down")
      return { json: async () => ({ jsonrpc: "2.0", id: 1, result: state.landed ? { hash: HASH } : null }) }
    }
    assert.equal(method, "eth_sendRawTransaction")
    state.sends.push({ url, tx: params[0] })
    const b = behaviour[url] ?? { ok: true }
    if (b.hang) {
      if (b.landsAnyway) state.landed = true
      return new Promise((_r, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))))
    }
    if (b.netError) {
      if (b.landsAnyway) state.landed = true
      throw new Error("ECONNRESET")
    }
    if (b.error) return { json: async () => ({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: b.error } }) }
    state.landed = true
    return { json: async () => ({ jsonrpc: "2.0", id: 1, result: HASH }) }
  }
  return { state, fetchImpl }
}

const run = (m, extra = {}) => broadcastSignedTx({ signedTx: SIGNED, txHash: HASH, rpcUrls: RPCS, fetchImpl: m.fetchImpl, timeoutMs: 40, ...extra })

test("M-4: first RPC accepts -> broadcast, sent exactly once", async () => {
  const m = mockChain({})
  const r = await run(m)
  assert.equal(r.status, "broadcast")
  assert.equal(m.state.sends.length, 1)
})

test("M-4: lost response but the tx landed -> found by hash, NOT re-sent", async () => {
  const m = mockChain({ [RPCS[0]]: { hang: true, landsAnyway: true } })
  const r = await run(m)
  assert.equal(r.status, "broadcast")
  assert.equal(m.state.sends.length, 1)
  assert.ok(m.state.lookups >= 1)
})

test("M-4: network error and tx unknown -> re-sends the SAME signed bytes only after a lookup", async () => {
  const m = mockChain({ [RPCS[0]]: { netError: true } })
  const r = await run(m)
  assert.equal(r.status, "broadcast")
  assert.equal(m.state.sends.length, 2)
  assert.ok(m.state.sends.every((s) => s.tx === SIGNED))
  assert.ok(m.state.lookups >= 1)
})

test("M-4: every node definitively rejects and hash unknown -> rejected (safe to restore)", async () => {
  const m = mockChain(Object.fromEntries(RPCS.map((u) => [u, { error: "insufficient funds for gas * price + value" }])))
  const r = await run(m)
  assert.equal(r.status, "rejected")
  assert.equal(m.state.sends.length, 3)
})

test("M-4: timeouts everywhere and hash not found -> unknown (points must stay held)", async () => {
  const m = mockChain(Object.fromEntries(RPCS.map((u) => [u, { hang: true }])))
  const r = await run(m)
  assert.equal(r.status, "unknown")
})

test("M-4: lookups unavailable after a definitive rejection -> unknown, never rejected", async () => {
  const m = mockChain(Object.fromEntries(RPCS.map((u) => [u, { error: "nonce too low" }])), { lookupDown: true })
  const r = await run(m)
  assert.equal(r.status, "unknown")
})

test("M-4: 'already known' and 'nonce too low' with our hash on chain -> broadcast", async () => {
  const known = mockChain({ [RPCS[0]]: { error: "already known" } })
  assert.equal((await run(known)).status, "broadcast")
  const mined = mockChain({ [RPCS[0]]: { error: "nonce too low" } }, { landed: true })
  assert.equal((await run(mined)).status, "broadcast")
  assert.equal(mined.state.sends.length, 1)
})

test("M-4: 'nonce too low' and our hash unknown everywhere -> rejected (another tx took the nonce)", async () => {
  const m = mockChain(Object.fromEntries(RPCS.map((u) => [u, { error: "nonce too low" }])))
  assert.equal((await run(m)).status, "rejected")
})

test("M-4: deadline stops further sends", async () => {
  const m = mockChain(Object.fromEntries(RPCS.map((u) => [u, { netError: true }])))
  const r = await run(m, { deadline: Date.now() - 1 })
  assert.equal(m.state.sends.length, 1)
  assert.equal(r.status, "unknown")
})

test("M-4: claim route uses pending nonce, idempotent broadcast, restores only on 'rejected'", async () => {
  const src = await read("app/api/auth/claim/route.ts")
  assert.match(src, /eth_getTransactionCount", \[walletAddress, "pending"\]/)
  assert.doesNotMatch(src, /rpcCall\("eth_sendRawTransaction"/)
  assert.match(src, /broadcastSignedTx\(\{/)
  const b = src.indexOf("const broadcast = await broadcastSignedTx(")
  assert.ok(src.lastIndexOf("distributionBroadcast = true", b) > src.lastIndexOf("pointsReserved = true", b))
  const rejectedBlock = src.slice(b, src.indexOf("const txHash = broadcast.txHash"))
  assert.match(rejectedBlock, /broadcast\.status === "rejected"/)
  assert.match(rejectedBlock, /restorePoints\(\)/)
  assert.equal((src.match(/wallet\.signTransaction\(/g) || []).length, 1)
})

test("M-4: amounts, recipients, payout wallet and eligibility code are byte-identical to before the fix", () => {
  const before = execFileSync("git", ["show", "554f952:app/api/auth/claim/route.ts"], { cwd: new URL("..", import.meta.url) }).toString()
  return read("app/api/auth/claim/route.ts").then((after) => {
    for (const needle of [
      'const tokenAmountWei = ethersLib.parseUnits(tokensToDistribute.toFixed(8), 18)',
      'const transferData = iface.encodeFunctionData("transfer", [recipientAddress, tokenAmountWei])',
      'const DIST_PRIVATE_KEY = process.env.DISTRIBUTION_WALLET_PRIVATE_KEY',
      'to: selectedToken.contractAddress,',
      "recipientAddress = address",
    ]) {
      assert.ok(before.includes(needle) && after.includes(needle), needle)
    }
    const strip = (s) => s.slice(s.indexOf("export const maxDuration"), s.indexOf("// SERVER-SIDE DISTRIBUTION"))
    // Allowed differences before distribution: the H-1 service-key accessor, and
    // resolving a wallet claim onto the primary points profile (linked wallets).
    const normalize = (s) =>
      s
        .replace("serviceRoleKey()", "process.env.SUPABASE_SERVICE_ROLE_KEY!")
        .replace(/const resolved = await resolvePointsFid\(request\)\n\s*const identity = resolved\?\.identity \?\? \(await getVerifiedIdentity\(request\)\)\n\s*userFid = resolved\?\.fid \?\? \(identity\?\.kind === "farcaster" \? identity\.fid : null\)/, 'const identity = await getVerifiedIdentity(request)\n    userFid = identity?.kind === "farcaster" ? identity.fid : null')
        .replace("userFid = resolved?.fid ?? (await canonicalPointsFid(identity))", "userFid = identity.fid")
        .replace(
          /\/\/ Points live on the primary profile for this wallet; payout goes ONLY to the signing wallet\.\n\s*const walletFid = await resolveWalletFid\(address\)\n\s*userFid = await canonicalPointsFid\(\{ kind: "wallet", fid: walletFid, wallet: address \}\)\n\s*await combineLinkedWalletPoints\(userFid\)/,
          '// Canonical pseudo-FID for wallet users; payout goes ONLY to the signing wallet.\n      userFid = await resolveWalletFid(address)',
        )
    const stripFeeCheck = (s) => {
      const a = s.indexOf("// === ANTI-SPAM: Check fee tx hash") !== -1
        ? s.indexOf("// === ANTI-SPAM: Check fee tx hash")
        : s.indexOf("// === ANTI-SPAM: Normalize and check fee tx hash")
      const b = s.indexOf("} catch (feeErr: any)")
      if (a === -1 || b === -1 || b <= a) return s
      return s.slice(0, a) + s.slice(b)
    }
    assert.equal(
      stripFeeCheck(normalize(strip(after))),
      stripFeeCheck(strip(before)),
      "everything before the distribution block (eligibility, amounts, recipient) is unchanged",
    )
  })
})
