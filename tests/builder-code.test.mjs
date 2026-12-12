// Base Builder Code (bc_gnsmr70u): proves the suffix lands on every contract-call path and never on plain ETH transfers.
// Run: node --test tests/builder-code.test.mjs   (prints the final calldata for each path)
import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { mkdtemp, writeFile as wf } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import { ethers } from "ethers"
import { Attribution } from "ox/erc8021"

const root = fileURLToPath(new URL("..", import.meta.url))
const out = join(await mkdtemp(join(tmpdir(), "bc-")), "bundle.mjs")
await build({
  stdin: {
    contents: 'export * from "./lib/wallet-tx.ts"; export * from "./lib/builder-code.ts"',
    resolveDir: root, sourcefile: "entry.ts", loader: "ts",
  },
  bundle: true, platform: "node", format: "esm", outfile: out, logLevel: "silent",
  external: ["ethers"], alias: { "@": root },
})
const m = await import(pathToFileURL(out).href)

const CODE = "bc_gnsmr70u"
const EXPECTED = "0x62635f676e736d723730750b0080218021802180218021802180218021"
const MARKER = "80218021802180218021802180218021"
const ME = "0x1111111111111111111111111111111111111111"
const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5"
const TOKEN = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
const APPROVE = "0x095ea7b3" + ROUTER.slice(2).toLowerCase().padStart(64, "0") + (1_000_000n).toString(16).padStart(64, "0")
const SWAP = "0xe21fd0e9" + "ab".repeat(180)
const decode = (data) => Attribution.fromData(data)

globalThis.fetch = async () => ({ json: async () => ({ status: "confirmed" }) })

test("suffix constant is a valid ERC-8021 suffix for bc_gnsmr70u", () => {
  assert.equal(m.DATA_SUFFIX, EXPECTED)
  assert.equal(m.BUILDER_CODE, CODE)
  assert.ok(m.DATA_SUFFIX.endsWith(MARKER))
  assert.deepEqual(decode("0xdeadbeef" + m.DATA_SUFFIX.slice(2)), { codes: [CODE], id: 0 })
  console.log("DATA_SUFFIX            ", m.DATA_SUFFIX)
})

test("appendBuilderAttribution: contract calls get it once, empty data never", () => {
  const a = m.appendBuilderAttribution(APPROVE)
  assert.ok(a.startsWith(APPROVE) && a.endsWith(MARKER) && a.length === APPROVE.length + (EXPECTED.length - 2))
  assert.equal(m.appendBuilderAttribution(a), a, "idempotent")
  assert.equal(m.appendBuilderAttribution("0x"), "0x")
  assert.equal(m.appendBuilderAttribution(""), "")
  assert.deepEqual(decode(a), { codes: [CODE], id: 0 })
})

test("sendSequential (approve + swap) -> eth_sendTransaction data ends in the suffix", async () => {
  const sent = []
  const provider = { request: async ({ method, params }) => { if (method === "eth_sendTransaction") { sent.push(params[0]); return "0x" + String(sent.length).padStart(64, "0") } return "0x" } }
  await m.sendSequential(provider, ME, [
    { to: TOKEN, data: APPROVE, kind: "approve" },
    { to: ROUTER, data: SWAP, value: "0" },
  ])
  assert.equal(sent.length, 2)
  for (const tx of sent) { assert.ok(tx.data.endsWith(MARKER)); assert.deepEqual(decode(tx.data), { codes: [CODE], id: 0 }) }
  assert.equal(sent[0].data, APPROVE + EXPECTED.slice(2))
  assert.equal(sent[1].data, SWAP + EXPECTED.slice(2))
  console.log("sendSequential approve ...", sent[0].data.slice(0, 18) + "..." + sent[0].data.slice(-60), "->", decode(sent[0].data).codes)
  console.log("sendSequential swap    ...", sent[1].data.slice(0, 18) + "..." + sent[1].data.slice(-60), "->", decode(sent[1].data).codes)
})

test("sendBatch -> wallet_sendCalls carries capabilities.dataSuffix (optional) and leaves calls untouched", async () => {
  let req
  const provider = { request: async (r) => { req = r; return { id: "0xabc" } } }
  const id = await m.sendBatch(provider, ME, [{ to: TOKEN, data: APPROVE }, { to: ROUTER, data: SWAP }])
  assert.equal(id, "0xabc")
  const p = req.params[0]
  assert.equal(req.method, "wallet_sendCalls")
  assert.deepEqual(p.capabilities, { dataSuffix: { value: EXPECTED, optional: true } })
  assert.equal(p.calls[0].data, APPROVE); assert.equal(p.calls[1].data, SWAP)
  assert.equal(p.atomicRequired, true); assert.equal(p.chainId, "0x2105")
  console.log("sendBatch capabilities ", JSON.stringify(p.capabilities))
})

test("sendBatch with only plain value transfers does not request the suffix", async () => {
  let req
  const provider = { request: async (r) => { req = r; return "0x1" } }
  await m.sendBatch(provider, ME, [{ to: ME, data: "0x", value: "1000" }])
  assert.equal(req.params[0].capabilities, undefined)
})

test("sendSequential leaves a plain native ETH transfer (empty data) untouched", async () => {
  let sent
  const provider = { request: async ({ method, params }) => { sent = params[0]; return "0x" + "1".repeat(64) } }
  await m.sendSequential(provider, ME, [{ to: ME, data: "0x", value: "1000" }])
  assert.equal(sent.data, "0x")
})

test("server payout paths: the signed ERC-20 transfer tx ends in the suffix and decodes to bc_gnsmr70u", async () => {
  const iface = new ethers.Interface(["function transfer(address to, uint256 amount) returns (bool)"])
  const wallet = new ethers.Wallet("0x" + "11".repeat(32)) // throwaway key, never funded
  const transferData = iface.encodeFunctionData("transfer", [ME, 1_000_000n])
  // same construction as app/api/auth/claim/route.ts and app/api/token-distribution/route.ts
  const tx = ethers.Transaction.from({ type: 2, chainId: 8453, nonce: 0, to: TOKEN, data: m.appendBuilderAttribution(transferData), value: 0n, gasLimit: 120000n, maxFeePerGas: 2_000_000n, maxPriorityFeePerGas: 1_000_000n })
  const signed = await wallet.signTransaction(tx)
  const back = ethers.Transaction.from(signed)
  assert.ok(back.data.endsWith(MARKER))
  assert.equal(back.data, transferData + EXPECTED.slice(2))
  assert.deepEqual(decode(back.data), { codes: [CODE], id: 0 })
  assert.equal(back.chainId, 8453n); assert.equal(back.gasLimit, 120000n)
  // the token contract still decodes its own arguments: trailing bytes are ignored
  assert.deepEqual(iface.decodeFunctionData("transfer", back.data.slice(0, transferData.length)).map(String), [ME, "1000000"])
  console.log("server signed tx data  ...", back.data.slice(0, 18) + "..." + back.data.slice(-60), "->", decode(back.data).codes)
})
