import assert from "node:assert/strict"
import test from "node:test"
import { build } from "esbuild"
import { mkdirSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const out = resolve(root, ".next", "stale-privy-test", `run-${process.pid}`)

test("a stale 'privy' active-wallet marker is ignored on the legacy rail", async () => {
  mkdirSync(out, { recursive: true })
  await build({
    stdin: { contents: `export * from "@/lib/wallet-providers"; export * from "@/lib/privy/bridge-status"`, resolveDir: root, loader: "ts" },
    outfile: join(out, "wp.mjs"), bundle: true, platform: "node", format: "esm", packages: "external",
    alias: { "@": root }, logLevel: "silent",
  })
  const data = new Map()
  globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) }
  const m = await import(join(out, "wp.mjs"))
  data.set(m.ACTIVE_WALLET_KEY, JSON.stringify({ method: "privy", address: `0x${"a".repeat(40)}` }))
  assert.equal(m.readActiveWallet(), null, "legacy rail (Coinbase in-app / mini app) must not see Privy's marker")
  m.setPrivyHostMode(true)
  assert.equal(m.readActiveWallet()?.method, "privy")
  m.setPrivyHostMode(false)
  data.set(m.ACTIVE_WALLET_KEY, JSON.stringify({ method: "injected", rdns: "io.metamask" }))
  assert.equal(m.readActiveWallet()?.rdns, "io.metamask")
  rmSync(out, { recursive: true, force: true })
})
