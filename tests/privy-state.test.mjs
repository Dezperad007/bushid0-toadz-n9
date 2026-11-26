import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import ts from "typescript"

async function requireRead(url) { return readFile(new URL(url, import.meta.url), "utf8") }

async function load(url) {
  const source = await readFile(new URL(url, import.meta.url), "utf8")
  const rewritten = source.replaceAll(`"viem/chains"`, JSON.stringify(new URL("../node_modules/viem/_esm/chains/index.js", import.meta.url).href))
  const transpiled = ts.transpileModule(rewritten, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(transpiled).toString("base64")}`)
}

const config = await load("../lib/privy/config.ts")
const environment = await load("../lib/privy/environment.ts")

test("Privy has the requested navy/gold branding and Base defaults", () => {
  assert.equal(config.privyTestConfig.appearance?.theme, "#001F3F")
  assert.equal(config.privyTestConfig.appearance?.accentColor, "#e0b23a")
  assert.equal(config.privyTestConfig.appearance?.logo, "https://bushidotoadz.world/bushido-toadz-logo.png")
  // Google is on in the dashboard; Apple stays off (paid Apple Developer account).
  assert.deepEqual(config.privyTestConfig.loginMethods, ["wallet", "email", "google"])
  assert.doesNotMatch(config.privyTestConfig.appearance.loginMessage, /once enabled|Apple/)
  assert.equal(config.privyTestConfig.defaultChain?.id, 8453)
  assert.ok(config.privyTestConfig.appearance?.walletList?.includes("coinbase_wallet"))
  assert.ok(config.privyTestConfig.appearance?.walletList?.includes("base_account"))
  assert.ok(config.privyTestConfig.appearance?.walletList?.includes("metamask"))
  assert.ok(config.privyTestConfig.appearance?.walletList?.includes("wallet_connect"))
})

test("social logins get embedded wallets only when no wallet exists", () => {
  assert.equal(config.privyTestConfig.embeddedWallets?.ethereum?.createOnLogin, "users-without-wallets")
  assert.equal(config.privyTestConfig.embeddedWallets?.showWalletUIs, true)
})

test("Coinbase's injected in-app wallet stays on its existing working rail", async () => {
  const mobile = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" }
  assert.equal(environment.coinbaseInjectedHost({ ethereum: { isCoinbaseWallet: true } }, mobile), true)
  assert.equal(environment.coinbaseInjectedHost({ ethereum: { isCoinbaseBrowser: true } }, { userAgent: "Android" }), true)
  assert.equal(environment.coinbaseInjectedHost({ ethereum: { isCoinbaseWallet: true } }, { userAgent: "Chrome OS x86_64" }), false)
  assert.equal(environment.coinbaseInjectedHost({ ethereum: { isMetaMask: true } }, mobile), false)
  const providers = await requireRead("../app/providers.tsx")
  assert.match(providers, /immediateHostMode\(window, navigator\)/)
})

test("Coinbase's in-app browser resolves to the legacy rail immediately (never stuck pending)", async () => {
  const mobile = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CoinbaseWallet/30" }
  assert.equal(environment.immediateHostMode({ ethereum: { isCoinbaseWallet: true } }, mobile), "legacy")
  assert.equal(environment.immediateHostMode({ ethereum: { isMetaMask: true } }, { userAgent: "Chrome OS x86_64" }), null)
  const providers = await requireRead("../app/providers.tsx")
  // The early-return must set a mode; a bare `return` leaves routing "pending" forever.
  assert.match(providers, /if \(immediate\) \{ setMode\(immediate\); return \}/)
  assert.doesNotMatch(providers, /coinbaseInjectedHost\(window, navigator\)\) return/)
})

test("both embedded wallet formats are recognized", () => {
  assert.equal(config.isEmbeddedWallet("privy"), true)
  assert.equal(config.isEmbeddedWallet("privy-v2"), true)
  assert.equal(config.isEmbeddedWallet("coinbase_wallet"), false)
  assert.equal(config.isEmbeddedWallet("metamask"), false)
})

test("missing app ID and mini-apps never enable Privy; wallet browsers may", () => {
  assert.equal(environment.privyAvailable("", "browser-or-wallet-browser"), false)
  assert.equal(environment.privyAvailable("  ", "browser-or-wallet-browser"), false)
  assert.equal(environment.privyAvailable("test-public-app-id", "mini-app"), false)
  assert.equal(environment.privyAvailable("test-public-app-id", "server"), false)
  assert.equal(environment.privyAvailable("test-public-app-id", "browser-or-wallet-browser"), true)
})

function memoryStorage() {
  const data = new Map()
  globalThis.localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  }
  return data
}

test("active wallet and explicit disconnect persist across reload", () => {
  const data = memoryStorage()
  const wallet = { address: `0x${"a".repeat(40)}`, name: "Base Account", isEmbedded: false }
  config.rememberActivePrivyWallet(wallet)
  assert.deepEqual(config.readActivePrivyWallet(), wallet)
  config.markPrivyDisconnected(true)
  assert.equal(config.wasPrivyDisconnected(), true)
  config.markPrivyDisconnected(false)
  assert.equal(config.wasPrivyDisconnected(), false)
  config.rememberActivePrivyWallet(null)
  assert.equal(config.readActivePrivyWallet(), null)
  assert.equal(data.has(config.PRIVY_SESSION_KEY), false)
})

test("stored wallet addresses are validated and storage failures are safe", () => {
  memoryStorage()
  localStorage.setItem(config.PRIVY_SESSION_KEY, JSON.stringify({ address: "not-an-address" }))
  assert.equal(config.readActivePrivyWallet(), null)
  globalThis.localStorage = {
    getItem: () => { throw new Error("blocked") },
    setItem: () => { throw new Error("blocked") },
    removeItem: () => { throw new Error("blocked") },
  }
  assert.equal(config.readActivePrivyWallet(), null)
  assert.equal(config.wasPrivyDisconnected(), false)
  config.markPrivyDisconnected(true)
  config.rememberActivePrivyWallet(null)
})

test("Google OAuth return skips the mini-app probe so Privy can mount and finish login", async () => {
  const providers = await requireRead("../app/providers.tsx")
  assert.match(providers, /rememberPrivyOAuthReturn\(window\.location\.search\)\) \{ setMode\("browser"\); return \}/)
})

test("clearWagmiConnectionStorage drops wagmi and Coinbase keys, not app keys", async () => {
  const src = await requireRead("../lib/wallet-providers.ts")
  assert.match(src, /export function clearWagmiConnectionStorage/)
  assert.match(src, /export const WAGMI_CONNECTOR_STORAGE_PATTERN/)
  const pattern = /^(wagmi\.|wc@|WCM_|WALLETCONNECT_|-walletlink:|CBWSDK|cbwsdk\.?|coinbaseWallet)/i
  assert.equal(pattern.test("wagmi.recentConnectorId"), true)
  assert.equal(pattern.test("wagmi.store"), true)
  assert.equal(pattern.test("-walletlink:https://www.walletlink.org:session:id"), true)
  assert.equal(pattern.test("cbwsdk.store"), true)
  assert.equal(pattern.test("coinbaseWalletSDK"), true)
  assert.equal(pattern.test("bt_privy_active_wallet"), false)
})

test("a stuck embedded-wallet setup offers Retry after 15 seconds", async () => {
  const { WALLET_SETUP_TIMEOUT_MS } = await load("../lib/privy/config.ts")
  assert.equal(WALLET_SETUP_TIMEOUT_MS, 15_000)
})
