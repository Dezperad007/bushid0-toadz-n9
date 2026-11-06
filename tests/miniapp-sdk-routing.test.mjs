import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { build } from "esbuild"
import { JSDOM } from "jsdom"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const out = resolve(root, ".next", "miniapp-sdk-test", `run-${process.pid}`)
let React, testing, hook, context, dom

before(async () => {
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, "fixture.ts"), `
    export { useFarcasterSdk } from "test-root/hooks/use-farcaster-sdk"
    export { PrivyRoutingModeContext } from "test-root/lib/privy/routing-mode"
  `)
  const sdk = `
    export const sdk = {
      isInMiniApp: async () => true,
      context: Promise.resolve({ client: { clientFid: 9152 } }),
      actions: { ready: async () => { globalThis.__miniapp.readyCalls++ } },
      getCapabilities: async () => [],
    }
  `
  await build({
    entryPoints: [join(out, "fixture.ts")], outfile: join(out, "fixture.mjs"), bundle: true,
    platform: "node", format: "esm", jsx: "automatic", packages: "external",
    alias: { "test-root": root, "@": root },
    plugins: [{ name: "test-sdk", setup(api) {
      api.onResolve({ filter: /^@farcaster\/(miniapp|frame)-sdk$/ }, () => ({ path: "farcaster", namespace: "test" }))
      api.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: sdk, loader: "js" }))
    } }], logLevel: "silent",
  })
  dom = new JSDOM('<div id="root"></div>', { url: "https://bushidotoadz.world", pretendToBeVisual: true })
  dom.window.ReactNativeWebView = {}
  for (const key of ["window", "document", "navigator", "location", "localStorage", "sessionStorage", "Event", "Node"]) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] })
  }
  React = await import("react")
  testing = await import("@testing-library/react/dist/index.js")
  const built = await import(`${join(out, "fixture.mjs")}?v=${Date.now()}`)
  hook = built.useFarcasterSdk
  context = built.PrivyRoutingModeContext
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.__miniapp = { readyCalls: 0, value: null }
})

after(() => { testing?.cleanup(); dom?.window.close(); rmSync(out, { recursive: true, force: true }) })

test("pending -> legacy resumes SDK initialization and dismisses the mini app splash", async () => {
  function Probe() {
    globalThis.__miniapp.value = hook()
    return null
  }
  const rendered = testing.render(React.createElement(context.Provider, { value: "pending" }, React.createElement(Probe)))
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(globalThis.__miniapp.readyCalls, 0)
  rendered.rerender(React.createElement(context.Provider, { value: "legacy" }, React.createElement(Probe)))
  await testing.waitFor(() => assert.equal(globalThis.__miniapp.value.isReady, true))
  assert.equal(globalThis.__miniapp.readyCalls, 1)
  assert.equal(globalThis.__miniapp.value.sdk !== null, true)
})
