import assert from "node:assert/strict"
import test from "node:test"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { spawnSync } from "node:child_process"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const out = mkdtempSync(join(tmpdir(), "bushido-wallet-connections-"))
try {
  writeFileSync(join(out, "fixture.ts"), `export * from "test-root/lib/privy/connection-state"`)
  const built = spawnSync(join(root, "node_modules/.bin/esbuild"), [
    join(out, "fixture.ts"), "--bundle", "--platform=node", "--format=esm",
    `--alias:test-root=${root}`, `--alias:@=${root}`, `--outfile=${join(out, "fixture.mjs")}`,
    '--tsconfig-raw={"compilerOptions":{"verbatimModuleSyntax":true}}', "--log-level=warning",
  ], { cwd: root, encoding: "utf8", timeout: 30_000 })
  if (built.status !== 0) throw new Error(built.stderr)
  const { currentExternalWallet, forgetPrivyWagmiState } = await import(pathToFileURL(join(out, "fixture.mjs")).href)
  const A = `0x${"a".repeat(40)}`
  const B = `0x${"b".repeat(40)}`
  const C = `0x${"c".repeat(40)}`
  const mockWallet = (address, accounts) => ({
    address, chainId: "eip155:8453", walletClientType: "metamask",
    getEthereumProvider: async () => ({ request: async ({ method }) => {
      assert.equal(method, "eth_requestAccounts")
      return accounts
    } }),
  })

  test("the extension's current selected account replaces its stale cached address", async () => {
    const cached = mockWallet(A, [B, A])
    const available = mockWallet(B, [B, A])
    const result = await currentExternalWallet(cached, [cached, available])
    assert.equal(result.wallet, available)
    assert.equal(result.addressChanged, true)
  })

  test("account updates ahead of Privy's collection preserve the live identity", async () => {
    const cached = mockWallet(A, [B, A])
    const result = await currentExternalWallet(cached, [cached])
    assert.equal(result.wallet.address, B)
    assert.equal(result.addressChanged, true)
  })

  test("an already current account takes precedence over another connected wallet", async () => {
    const cached = mockWallet(A, [A, B])
    const another = mockWallet(C, [C])
    const result = await currentExternalWallet(cached, [cached, another])
    assert.equal(result.wallet, cached)
    assert.equal(result.addressChanged, false)
  })

  test("stale cached accounts never shadow the first account now supplied by eth_requestAccounts", async () => {
    const cached = mockWallet(A, [B])
    const result = await currentExternalWallet(cached, [cached])
    assert.equal(result.wallet.address, B)
  })

  test("an account race during resolution is rejected, never silently signed as the old account", async () => {
    let requestCount = 0
    const cached = { address: A, chainId: "eip155:8453", walletClientType: "metamask", getEthereumProvider: async () => ({
      request: async () => { requestCount++; return [requestCount === 1 ? B : C] },
    }) }
    await assert.rejects(() => currentExternalWallet(cached, [cached]), /changed while connecting/)
  })

  test("absent or unauthorized extension accounts fail visibly without a fallback", async () => {
    for (const accounts of [null, [], ["not-an-address"]]) {
      const cached = mockWallet(A, accounts)
      await assert.rejects(() => currentExternalWallet(cached, [cached]), /No current wallet account|did not provide an account/)
    }
  })

  test("disconnect clears active wagmi connections, connector hints, and legacy auto-connect", async () => {
    const memory = new Map([
      ["toby_wallet_active", JSON.stringify({ method: "injected", address: A })],
      ["toby_wallet_state", JSON.stringify({ address: A, walletType: "injected" })],
      ["toby_wc_session", "1"],
      ["recentConnectorId", "io.metamask"],
      ["io.metamask.disconnected", "shim"],
      ["wagmi.recentConnectorId", "io.metamask.coinbase"],
    ])
    globalThis.window = { dispatchEvent() {} }
    globalThis.Event = class Event { constructor(type) { this.type = type } }
    globalThis.localStorage = {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => memory.set(key, value),
      removeItem: (key) => memory.delete(key),
    }
    let disconnected = 0
    const connector = { id: "io.metamask", disconnect: async () => { disconnected++ } }
    const config = {
      connectors: [connector],
      state: { connections: new Map([["test", { connector }]]), current: "test", status: "connected" },
      storage: { async removeItem(key) { memory.delete(key) } },
      setState(updater) { this.state = updater(this.state) },
    }
    await forgetPrivyWagmiState(config)
    assert.equal(disconnected, 1)
    assert.equal(config.state.connections.size, 0)
    assert.equal(config.state.current, null)
    assert.equal(config.state.status, "disconnected")
    for (const key of ["recentConnectorId", "io.metamask.disconnected", "wagmi.recentConnectorId", "toby_wallet_active", "toby_wallet_state", "toby_wc_session"]) {
      assert.equal(memory.has(key), false, `${key} must not survive logout`)
    }
  })
} finally {
  rmSync(out, { force: true, recursive: true })
}
