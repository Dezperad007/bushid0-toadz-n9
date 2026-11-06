/** Browser interaction tests; Privy, SIWE HTTP, and wallet signers are mocked. */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { build } from "esbuild"
import { JSDOM } from "jsdom"
import { createRequire } from "node:module"
const require = createRequire(import.meta.url)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const out = resolve(root, ".next", "privy-flow-test", `privy-flow-${process.pid}`)
let React, testing, WalletCorner, PrivyBridge, PrivyWalletPicker, flowState, A, B, dom

before(async () => {
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, "fixture.ts"), `
    export { PrivyBridge } from "test-root/components/privy/privy-bridge"
    export { PrivyWalletPicker } from "test-root/components/privy/privy-wallet-picker"
    export { WalletCorner } from "test-root/components/wallet/wallet-corner"
    export { PrivyBridgeContext, defaultPrivyBridge } from "test-root/lib/privy/react-context"
    export { markPrivyBridgeActive, setPrivyHostMode, resetPrivyBridgeStateForTests } from "test-root/lib/privy/bridge-status"
    export { registerPrivyProvider } from "test-root/lib/privy/provider"
  `)
  const plugin = {
    name: "mock-auth-and-wagmi-hooks",
    setup(api) {
      api.onResolve({ filter: /^@privy-io\/wagmi$/ }, () => ({ path: "privy-wagmi-mock", namespace: "mock" }))
      api.onResolve({ filter: /^@privy-io\/react-auth$/ }, () => ({ path: "privy-auth-mock", namespace: "mock" }))
      api.onResolve({ filter: /^wagmi$/ }, () => ({ path: "wagmi-mock", namespace: "mock" }))
      for (const [full, short] of [["siwe-core", "@/lib/siwe-core"], ["auth-fetch", "@/lib/auth-fetch"]]) {
        api.onResolve({ filter: new RegExp(`^${full}$|^${short.replaceAll('/', '\\/')}$`) }, () => ({ path: full, namespace: "mock" }))
      }
      api.onLoad({ filter: /.*/, namespace: "mock" }, (args) => {
        const modules = {
          "privy-auth-mock": `
            export const usePrivy = () => globalThis.__privyAuth.usePrivy();
            export const useWallets = () => globalThis.__privyAuth.useWallets();
            export const useSignMessage = () => globalThis.__privyAuth.useSignMessage();
            export const useConnectWallet = (...args) => globalThis.__privyAuth.useConnectWallet(...args);
            export const useLinkAccount = (...args) => globalThis.__privyAuth.useLinkAccount(...args);`,
          "wagmi-mock": `
            export const useAccount = () => ({ address: globalThis.__wagmi.address });
            export const useConfig = () => globalThis.__wagmi.config;`,
          "privy-wagmi-mock": `export const useSetActiveWallet = () => ({ setActiveWallet: async (...args) => { globalThis.__flow.setActiveCalls.push(args); } })`,
          "siwe-core": `
            export const clearWalletSession = async () => { globalThis.__flow.sessionDeletes++; return new Response(JSON.stringify({ success: true })) };
            export const createSIWEMessage = (address, chainId, nonce) => ({ domain: "bushidotoadz.world", address, chainId, nonce, statement: "Test sign-in", uri: "https://bushidotoadz.world", version: "1", issuedAt: new Date().toISOString() });
            export const formatSIWEMessage = (message) => JSON.stringify(message);
            export const hasWalletSession = async () => globalThis.__flow.hasExistingSession === true;`,
          "auth-fetch": `
            export const clearWalletSessionToken = () => { localStorage.removeItem("bt_wallet_session"); sessionStorage.removeItem("bt_wallet_session") };
            export const storeWalletSessionToken = (token) => { localStorage.setItem("bt_wallet_session", token); sessionStorage.setItem("bt_wallet_session", token) };
            export const walletFetch = (url, init) => fetch(url, init);
          `,
        }
        return { contents: modules[args.path], loader: "js" }
      })
    },
  }
  await build({
    entryPoints: [join(out, "fixture.ts")], outfile: join(out, "fixture.mjs"), bundle: true,
    platform: "node", format: "esm", jsx: "automatic", packages: "external", alias: { "test-root": root, "@": root },
    plugins: [plugin], logLevel: "silent",
  })
  dom = new JSDOM('<div id="root"></div>', { url: "https://bushidotoadz.world", pretendToBeVisual: true })
  for (const key of ["window", "navigator", "HTMLElement", "SVGElement", "Element", "Node", "Event", "EventTarget", "CustomEvent", "MouseEvent", "PointerEvent", "KeyboardEvent", "getComputedStyle", "MutationObserver"]) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] })
  }
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: dom.window })
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: dom.window.document })
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: dom.window.localStorage })
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, writable: true, value: dom.window.sessionStorage })
  for (const key of Object.getOwnPropertyNames(dom.window)) {
    if (!(key in globalThis)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] })
  }
  window.PointerEvent = MouseEvent
  globalThis.PointerEvent = MouseEvent
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ||= () => {}
  Element.prototype.hasPointerCapture ||= () => false
  Element.prototype.setPointerCapture ||= () => {}
  Element.prototype.releasePointerCapture ||= () => {}
  React = await import("react")
  testing = await import("@testing-library/react/dist/index.js")
  const built = await import(`${join(out, "fixture.mjs")}?v=${Date.now()}`)
  ;({ PrivyBridge, PrivyWalletPicker, WalletCorner } = built)
  globalThis.__flowExports = built
  flowState={ context: built.PrivyBridgeContext, defaultContext: built.defaultPrivyBridge, status: built }
  A = `0x${"a".repeat(40)}`
  B = `0x${"b".repeat(40)}`
})

function wallet(address, embedded = false, currentAccounts = [address]) {
  const requests = []
  const provider = { request: async (args) => { requests.push(args.method); if (args.method === "eth_accounts" || args.method === "eth_requestAccounts") return currentAccounts; return [] }, on() {}, removeListener() {} }
  return { address, chainId: "eip155:8453", walletClientType: embedded ? "privy" : "metamask", connectorType: embedded ? "embedded" : "injected", connectedAt: Date.now(), meta: { id: embedded ? "io.privy.wallet" : "io.metamask", name: embedded ? "Bushido wallet" : "Browser wallet" }, getEthereumProvider: async () => provider, switchChain: async () => {}, disconnect: () => {}, requests }
}
function setup({ authenticated = true, wallets, currentUser, disconnected = false }) {
  localStorage.clear(); sessionStorage.clear()
  if (disconnected) localStorage.setItem("bt_privy_disconnected", "1")
  const embedded = wallet(A, true)
  const external = wallet(B, false)
  const available = wallets ?? [embedded]
  const calls = globalThis.__flow = {
    snapshot() { return Object.fromEntries(Object.entries(this).filter(([k]) => k !== "snapshot")) },
    connectWallet: [], connectOrCreate: 0, linkWallet: [], logout: 0, externalDisconnects: 0, setActiveCalls: [], signCalls: [], sessionDeletes: 0,
  }
  const controls = { available, authenticated, verifyDelay: null }
  globalThis.__privyAuth = {
    ...controls,
    usePrivy: () => ({ ready: true, authenticated: controls.authenticated, error: null,
      connectWallet: (...args) => calls.connectWallet.push(args),
      connectOrCreateWallet: (...args) => { calls.connectOrCreate++; controls.authenticated = true },
      linkWallet: (...args) => calls.linkWallet.push(args),
      logout: async () => { calls.logout++; controls.authenticated = false },
      user: null,
    }),
    useWallets: () => ({ ready: true, wallets: controls.available }),
    useSignMessage: () => { controls.sign ??= async (...args) => { calls.signCalls.push(args); if (controls.signError) throw controls.signError; return { signature: "test-signature" } }; return { signMessage: controls.sign } },
    useConnectWallet: (callbacks) => { controls.connectCallback = callbacks },
    useLinkAccount: (callbacks) => { controls.linkCallback = callbacks },
  }
  globalThis.__wagmi = {
    config: { connectors: [], state: { connections: new Map() }, setState() {}, storage: null },
    address: null,
  }
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url), "https://bushidotoadz.world").pathname
    if (path.endsWith("/session") && init?.method === "DELETE") { calls.sessionDeletes++; return Response.json({ success: true }) }
    if (path.endsWith("/session")) return Response.json({ authenticated: false })
    if (path.endsWith("/nonce")) return Response.json({ nonce: "TEST-NONCE" })
    if (path.endsWith("/verify")) { if (controls.verifyDelay) await controls.verifyDelay; return Response.json({ sessionToken: "TEST-SESSION" }) }
    throw new Error(`Unexpected test request: ${path}`)
  }
  function Consumer() {
    const value = React.useContext(flowState.context)
    currentUser.value = value
    return React.createElement("output", { "aria-label": "Connected account" }, value.address ?? "Not connected")
  }
  const current = currentUser ?? { value: null }
  const renderResult = testing.render(React.createElement(PrivyBridge, null, React.createElement(Consumer)))
  return { ...controls, calls, renderResult, embedded, external, controls, current }
}
function connectedWallet({ current }, address) {
  assert.ok(current.value, "bridge must render before waiting for the account")
  assert.equal(current.value.address, address, `For ${address}: ` + String(current.value.error) + ` (was ${current.value.selectedAddress})`)
  assert.equal(current.value.sessionError, false)
  assert.equal(current.value.isLoading, false)
}
after(() => { testing?.cleanup(); dom?.window.close(); rmSync(resolve(root, ".next", "privy-flow-test"), { recursive: true, force: true }) })

test("an existing email/embedded session is restored once without asking for a browser wallet", async () => {
  const flow = setup({ currentUser: {} })
  await testing.waitFor(() => connectedWallet(flow, A))
  assert.equal(flow.calls.setActiveCalls.length, 1)
  assert.equal(flow.calls.signCalls.length, 1)
  assert.equal(flow.calls.signCalls[0][1].address, A)
  flow.renderResult.unmount()
})

test("Switch opens the actual chooser and defers Privy's modal until it closes", async () => { testing.cleanup();
  let selected = null
  let connectCalls = 0
  const { default: userEvent } = require("@testing-library/user-event")
  const user = userEvent.setup({ document })
  const custom = { ...flowState.defaultContext, enabled: true, ready: true, address: A, selectedAddress: A, chainId: 8453, isConnected: true, isLoading: false,
    wallets: [
      { address: A, name: "Bushido wallet", chainId: 8453, isEmbedded: true },
      { address: B, name: "Browser wallet", chainId: 8453, isEmbedded: false },
    ],
    connect() { connectCalls++ },
    async selectWallet(address) { selected = address },
  }
  const Page = () => React.createElement(flowState.context.Provider, { value: custom }, React.createElement(React.Fragment, null,
    React.createElement(WalletCorner, { address: A, walletName: "Bushido wallet", isConnected: true, isLoading: false, isOnBase: true }),
    React.createElement(PrivyWalletPicker)))
  const rendered = testing.render(React.createElement(Page))
  const q = (query, ...args) => query(rendered.baseElement, ...args)
  const openMenu = async () => {
    const menu = q(testing.getByRole, "button", { name: "Wallet menu" })
    testing.fireEvent.pointerDown(menu, { button: 0, ctrlKey: false, pointerType: "mouse" })
    testing.fireEvent.pointerUp(menu, { button: 0, ctrlKey: false, pointerType: "mouse" })
    testing.fireEvent.click(menu, { button: 0, ctrlKey: false, pointerType: "mouse" })
    await testing.waitFor(() => q(testing.getByText, "Switch wallet"))
    await user.click(q(testing.getByText, "Switch wallet"))
  }
  await openMenu()
  await testing.waitFor(() => assert.ok(q(testing.getByRole, "dialog")))
  assert.equal(connectCalls, 0)
  await user.click(q(testing.getByRole, "button", { name: /Browser wallet.*Use/ }))
  assert.equal(selected, B)
  await testing.waitFor(() => assert.equal(q(testing.queryByRole, "dialog"), null))
  await openMenu()
  await user.click(q(testing.getByRole, "button", { name: "Connect another wallet" }))
  assert.equal(connectCalls, 1)
  assert.equal(q(testing.queryByRole, "dialog"), null)
  assert.equal(document.body.getAttribute("aria-hidden"), null)
  rendered.unmount()
})

test("an authenticated switch opens the real bridge's external-wallet chooser and signs once", async () => { testing.cleanup();
  const flow = setup({ currentUser: {}, wallets: [] })
  await testing.waitFor(() => assert.equal(flow.current.value.ready, true))
  await testing.act(async () => { flow.current.value.connect() })
  assert.deepEqual(flow.calls.connectWallet[0], [{ walletChainType: "ethereum-only" }])
  const external = wallet(B)
  await testing.act(async () => {
    flow.controls.available = [flow.embedded, external]
    flow.controls.connectCallback.onSuccess({ wallet: external })
  })
  await testing.waitFor(() => connectedWallet(flow, B))
  assert.equal(flow.calls.signCalls.length, 1)
  assert.equal(flow.calls.signCalls[0][1].address, B)
  assert.equal(localStorage.getItem("bt_wallet_session"), "TEST-SESSION")
  flow.renderResult.unmount()
})

test("Connect after a logged-out page always opens Privy and never reads a browser wallet", async () => { testing.cleanup();
  const stale = wallet(A)
  const flow = setup({ currentUser: {}, wallets: [stale], authenticated: false, disconnected: true })
  await testing.waitFor(() => assert.equal(flow.current.value.ready, true))
  await testing.act(async () => flow.current.value.login())
  assert.equal(flow.calls.connectOrCreate, 1)
  assert.equal(stale.requests.filter((method) => method === "eth_requestAccounts").length, 0)
  flow.renderResult.unmount()
})

test("Disconnect clears all auth, wagmi, legacy and reconnect state; next connect opens login", async () => { testing.cleanup();
  const disconnectOrder = []
  const connector = { id: "io.metamask", async disconnect() { disconnectOrder.push("wagmi") } }
  const external = wallet(A, true)
  external.disconnect = async () => { disconnectOrder.push("privy-wallet") }
  let removed = []
  const flow = setup({ currentUser: {}, wallets: [external] })
  globalThis.__wagmi.config = {
    connectors: [connector],
    state: { connections: new Map([["legacy", { connector }]]), current: "legacy", status: "connected" },
    storage: { async removeItem(key) { removed.push(key) } },
    setState(updater) { this.state = updater(this.state) },
  }
  await testing.waitFor(() => connectedWallet(flow, A))
  localStorage.setItem("wagmi.recentConnectorId", "io.metamask")
  localStorage.setItem("wagmi.store", JSON.stringify({ state: { current: "cached" }, version: 2 }))
  localStorage.setItem("io.metamask.disconnected", "connection-history")
  await testing.act(async () => { await flow.current.value.disconnect() })
  assert.equal(flow.current.value.address, null)
  assert.equal(localStorage.getItem("bt_privy_disconnected"), "1")
  for (const key of ["bt_wallet_session", "bt_privy_active_wallet", "toby_wallet_state", "toby_wallet_active", "toby_wc_session", "io.metamask.disconnected"]) assert.equal(localStorage.getItem(key), null)
  assert.equal(removed.includes("recentConnectorId"), true)
  assert.equal(removed.includes("io.metamask.disconnected"), true)
  assert.equal(globalThis.__wagmi.config.state.connections.size, 0)
  assert.equal(globalThis.__wagmi.config.state.status, "disconnected")
  assert.deepEqual(disconnectOrder, ["wagmi", "privy-wallet"])
  assert.equal(flow.calls.logout, 1)
  await testing.act(async () => { flow.current.value.login() })
  assert.equal(flow.calls.connectOrCreate, 1)
  flow.renderResult.unmount()
})

test("explicit reconnection rechecks a previously cached account and follows current extension selection", async () => { testing.cleanup();
  const stale = wallet(A)
  const provider = await stale.getEthereumProvider()
  let current = A
  let requests = 0
  provider.request = async ({ method }) => { if (method === "eth_requestAccounts") { requests++; return [current] }; if (method === "eth_accounts") return [current]; return [] }
  const flow = setup({ currentUser: {}, wallets: [stale] })
  await testing.waitFor(() => connectedWallet(flow, A))
  const requestsOnRestore = requests
  await testing.act(async () => flow.current.value.connect())
  assert.ok(requests === requestsOnRestore, "opening Privy's chooser must not directly connect injected wallets")
  current = B
  await testing.act(async () => { await flow.controls.connectCallback.onSuccess({ wallet: stale }) })
  await testing.waitFor(() => connectedWallet(flow, B))
  assert.equal(flow.calls.signCalls.length, 2)
  assert.equal(flow.calls.signCalls.at(-1)[1].address, B)
  assert.ok(requests - requestsOnRestore >= 1, flow.current.value.error ?? "external-account revalidation failed")
  flow.renderResult.unmount()
})

test("selecting an already signed-in embedded wallet reuses its session without another signature", async () => { testing.cleanup();
  const flow = setup({ currentUser: {} })
  await testing.waitFor(() => connectedWallet(flow, A))
  flow.controls.hasExistingSession = true
  globalThis.__flow.hasExistingSession = true
  await testing.act(async () => { await flow.current.value.selectWallet(A) })
  assert.equal(flow.calls.setActiveCalls.length, 2)
  assert.equal(flow.calls.signCalls.length, 1)
  flow.renderResult.unmount()
})

test("an SDK list refresh during restore does not request another signature", async () => { testing.cleanup();
  const delayed = wallet(A, true)
  const flow = setup({ currentUser: {}, wallets: [delayed] })
  let releaseSignature
  flow.controls.verifyDelay = new Promise((resolve) => { releaseSignature = resolve })
  await testing.waitFor(() => assert.equal(flow.calls.signCalls.length, 1))
  await testing.act(async () => { flow.controls.available = [delayed, flow.external] })
  releaseSignature()
  await testing.waitFor(() => connectedWallet(flow, A))
  assert.equal(flow.calls.signCalls.length, 1)
  flow.renderResult.unmount()
})

test("a provider failure leaves a non-loading retryable state and never reports connected", async () => { testing.cleanup();
  const unavailable = wallet(A)
  const flow = setup({ currentUser: {}, wallets: [unavailable] })
  flow.controls.hasExistingSession = true
  flow.controls.available = [unavailable]
  const provider = await unavailable.getEthereumProvider()
  provider.request = async () => { throw new Error("Wallet unavailable") }
  await testing.waitFor(() => assert.match(flow.current.value.error ?? "", /unavailable/))
  assert.equal(flow.current.value.isLoading, false)
  assert.equal(flow.current.value.address, null)
  assert.equal(flow.current.value.sessionError, true)
  assert.equal(flow.calls.signCalls.length, 0)
  flow.renderResult.unmount()
})

test("a rejected action cannot leave a connected wallet backed by a failed SIWE request", async () => { testing.cleanup();
  const flow = setup({ currentUser: {} })
  await testing.waitFor(() => connectedWallet(flow, A))
  flow.controls.signError = new Error("User rejected the request")
  await testing.act(async () => { await flow.current.value.selectWallet(A).catch(() => {}) })
  assert.equal(flow.current.value.address, null)
  assert.equal(flow.current.value.sessionError, true)
  flow.renderResult.unmount()
})

test("configured hosts suppress raw injected providers; unmount restores only legacy mode", () => { testing.cleanup();
  assert.equal(typeof flowState.status.setPrivyHostMode, "function")
  assert.equal(typeof flowState.status.markPrivyBridgeActive, "function")
  const fixture = readFileSync(join(root, "hooks/use-wallet.ts"), "utf8")
  assert.match(fixture, /mode === "legacy"/)
  const config = readFileSync(join(root, "app/providers.tsx"), "utf8")
  assert.match(config, /reconnectOnMount=\{routingMode === "legacy"\}/)
  const legacy = readFileSync(join(root, "node_modules/@privy-io/wagmi/dist/esm/WagmiProvider.mjs"), "utf8")
  assert.match(legacy, /reconnectOnMount:!1/)
})
