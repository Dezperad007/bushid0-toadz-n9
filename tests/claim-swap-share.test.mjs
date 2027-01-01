/** Post-claim swaps change the shared token, amount and value; all wallet calls are mocked. */
import assert from "node:assert/strict"
import { after, before, beforeEach, test } from "node:test"
import { build } from "esbuild"
import { JSDOM } from "jsdom"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import ts from "typescript"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const base = "https://bushidotoadz.world"
const out = resolve(root, ".next", "claim-swap-share-test", `run-${process.pid}`)
const wallet = "0x1111111111111111111111111111111111111111"
const router = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5"
const hash = "0x" + "ab".repeat(32)
const transfer = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
const raw = (n) => (BigInt(Math.round(n * 1000)) * 10n ** 15n).toString()
const topic = (a) => "0x" + a.slice(2).padStart(64, "0")
const targets = {
  TOBY: { amount: 12345.678, mark: "🟦", art: "/tokens/toby.png" },
  TABOSHI: { amount: 2.345, mark: "🍃", art: "/tokens/taboshi-leaf.png" },
  PATIENCE: { amount: 3.456, mark: "🔺", art: "/tokens/patience-triangle.png" },
  BUSHID0TOADZ7: { amount: 789.123, mark: "🌀", art: "/tokens/bushid0toadz7.png" },
}
let React, testing, renderToStaticMarkup, dom, m
let mode, target, builds, sent
const opened = [], casts = [], shares = []
const realFetch = globalThis.fetch

const claim = (symbol = "BUSHID0TOADZ7") => ({
  tokens: 13033.333,
  tokenInfo: { symbol, name: symbol },
  estimatedValueUSD: 0.42,
  live: true,
  recipientAddress: wallet,
  transactionHash: "0x" + "cd".repeat(32),
})

before(async () => {
  mkdirSync(out, { recursive: true })
  // Use the actual page wiring without rendering the rest of the home page.
  const page = ts.createSourceFile("page.tsx", readFileSync(join(root, "app/page.tsx"), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const elements = {}
  const declarations = []
  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) && ["ClaimTradeSuggestion", "ClaimShareModal"].includes(node.tagName.getText(page))) {
      elements[node.tagName.getText(page)] = node.getText(page)
    }
    if (ts.isVariableStatement(node) && /\[(claimedLoot, setClaimedLoot|claimSwapShare, setClaimSwapShare)\]/.test(node.getText(page).slice(0, 80))) {
      declarations.push(node.getText(page))
    }
    ts.forEachChild(node, visit)
  }
  visit(page)
  assert.ok(elements.ClaimTradeSuggestion && elements.ClaimShareModal)
  assert.equal(declarations.length, 2, "page should hold separate claim and swap-share state")

  {
    const modal = ts.createSourceFile("modal.tsx", elements.ClaimShareModal, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const attr = modal.statements[0].expression.attributes.properties.find((a) => a.name?.getText(modal) === "onCast")
    assert.ok(attr)
    elements.ClaimShareModal = elements.ClaimShareModal.replace(attr.getText(modal), "onCast={onCast}")
  }
  writeFileSync(join(out, "harness.tsx"), `
    import { useState } from "react"
    import { ClaimTradeSuggestion } from "@/components/claim-trade-suggestion"
    import { ClaimShareModal } from "@/components/claim-share-modal"
    export function Harness({ initial, onCast }: any) {
      ${declarations.join("\n")}
      const wallet = { address: initial.recipientAddress }
      const showClaimShare = true
      const setShowClaimShare = () => {}
      const hasSharedClaim = false
      const user = null
      const sdk = null
      const isSDKReady = false
      const isMiniAppEnvironment = false
      const awardClaimSharePoints = async () => {}
      return <>
        <button onClick={() => setClaimedLoot(initial)}>Load claim</button>
        <button onClick={() => setClaimedLoot({ ...initial, transactionHash: "next" })}>Next claim</button>
        {claimedLoot && <>
          {claimedLoot.live !== false && ${elements.ClaimTradeSuggestion}}
          ${elements.ClaimShareModal}
        </>}
        <output data-testid="claim">{JSON.stringify(claimedLoot)}</output>
      </>
    }
  `)
  writeFileSync(join(out, "fixture.ts"), `
    export { Harness } from "./harness"
    export { SwapConfirmCard } from "@/components/agent/swap-confirm-card"
    export { BASE_TOKENS } from "@/lib/base-tokens"
    export { default as ShareClaimPage, generateMetadata } from "@/app/share/claim/page"
    export { GET as og } from "@/app/share/claim/og/route"
  `)
  const mocks = {
    "@/hooks/use-farcaster-sdk": "export function useFarcasterSDK() { return { sdk: null } }",
    "@/lib/wallet-tx": `
      export const prepareSigner = async () => globalThis.__claimSwapProvider
      export const buildCheckedSwap = (...args) => globalThis.__claimSwapBuild(...args)
      export const sendSequential = async () => {
        globalThis.__claimSwapSent += 1
        if (globalThis.__claimSwapMode === "cancelled") throw new Error("User rejected the request")
        return "${hash}"
      }
      export const isUserRejection = (e) => /rejected/i.test(e?.message || "")
      export const waitForSwap = async () => globalThis.__claimSwapMode === "reverted" ? "reverted" : "confirmed"
    `,
  }
  await build({
    entryPoints: [join(out, "fixture.ts")], outfile: join(out, "fixture.cjs"), bundle: true,
    platform: "node", format: "cjs", jsx: "automatic", packages: "external",
    alias: { "@": root },
    plugins: [{ name: "mock-wallet", setup(api) {
      api.onResolve({ filter: /.*/ }, (args) => {
        if (args.path === "next/og") return { path: "og", namespace: "test" }
        if (mocks[args.path]) {
          // The helper only imports types from wallet-tx.
          return { path: args.path, namespace: "test" }
        }
      })
      api.onLoad({ filter: /.*/, namespace: "test" }, (args) => ({
        contents: args.path === "og"
          ? "export class ImageResponse { constructor(element, options) { this.element = element; this.options = options } }"
          : mocks[args.path],
        loader: "js",
      }))
    } }],
    logLevel: "silent",
  })

  dom = new JSDOM('<div id="root"></div>', { url: base, pretendToBeVisual: true })
  for (const key of ["window", "document", "navigator", "location", "Event", "MouseEvent", "Node", "HTMLElement"]) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] })
  }
  dom.window.open = (url) => { opened.push(url); return null }
  Object.defineProperty(dom.window.navigator, "share", { configurable: true, value: async (data) => { shares.push(data) } })
  React = await import("react")
  testing = await import("@testing-library/react/dist/index.js")
  ;({ renderToStaticMarkup } = await import("react-dom/server"))
  m = createRequire(import.meta.url)(join(out, "fixture.cjs"))
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

function quote(to, from = "BUSHID0TOADZ7") {
  const a = m.BASE_TOKENS[from], b = m.BASE_TOKENS[to]
  const initial = targets[to].amount + 1
  return {
    sell: { symbol: a.symbol, address: a.address, decimals: a.decimals, amount: "13033.333", amountRaw: raw(13033.333), usd: 0.2 },
    buy: { symbol: b.symbol, address: b.address, decimals: b.decimals, amount: initial.toFixed(3), amountRaw: raw(initial), usd: 0.19 },
    priceImpactPct: -0.2, gasUsd: 0.001, rate: "1", hops: 1, feeBps: 0, feeAmount: "0",
    warnings: [], requiresConfirmation: true,
  }
}

beforeEach(() => {
  testing.cleanup()
  mode = "confirmed"
  target = "TABOSHI"
  builds = 0
  opened.length = casts.length = shares.length = 0
  globalThis.__claimSwapSent = 0
  globalThis.__claimSwapMode = mode
  globalThis.__claimSwapProvider = {
    request: async ({ method, params }) => {
      assert.equal(method, "eth_getTransactionReceipt")
      assert.deepEqual(params, [hash])
      if (mode === "no-receipt") throw new Error("Unsupported method")
      return {
        status: "0x1",
        logs: [{
          address: m.BASE_TOKENS[target].address,
          topics: [transfer, topic(router), topic(wallet)],
          data: "0x" + BigInt(raw(targets[target].amount)).toString(16).padStart(64, "0"),
        }],
      }
    },
  }
  globalThis.__claimSwapBuild = async (params) => {
    builds++
    assert.equal(params.buyToken.toLowerCase(), m.BASE_TOKENS[target].address.toLowerCase())
    const amount = targets[target].amount + 0.5
    const built = {
      txs: [{ to: router, data: "0x" }],
      amountIn: raw(13033.333),
      amountOut: raw(amount),
      amountOutFormatted: amount.toFixed(3),
      minAmountOut: raw(targets[target].amount),
      minAmountOutFormatted: targets[target].amount.toFixed(3),
      fresh: { buyAmount: amount.toFixed(3), buyUsd: 0.15 * amount / targets[target].amount, sellUsd: 0.2, priceImpactPct: -0.2 },
    }
    if (mode === "requote" && builds === 1) return { kind: "requote", build: built, worseBps: 200 }
    return { kind: "ok", build: built }
  }
  globalThis.fetch = async (input) => {
    const url = new URL(String(input), base)
    assert.equal(url.pathname, "/api/swap/route-quote")
    return { ok: true, json: async () => ({ quote: quote(url.searchParams.get("buyToken")) }) }
  }
})

after(() => {
  testing?.cleanup()
  dom?.window.close()
  globalThis.fetch = realFetch
  for (const key of ["__claimSwapProvider", "__claimSwapBuild", "__claimSwapSent", "__claimSwapMode"]) delete globalThis[key]
  rmSync(out, { recursive: true, force: true })
})

async function click(ui, name) {
  const button = await testing.waitFor(() => ui.getByRole("button", { name }))
  await testing.act(async () => { testing.fireEvent.click(button) })
}
function setMode(value) {
  mode = value
  globalThis.__claimSwapMode = value
}
async function start(initial = claim()) {
  const ui = testing.render(React.createElement(m.Harness, {
    initial,
    onCast: async (text, embeds) => { casts.push({ text, embeds }); return true },
  }))
  await click(ui, "Load claim")
  return ui
}
async function review(ui, to) {
  target = to
  await testing.act(async () => {
    testing.fireEvent.click(ui.getByRole("button", { name: new RegExp("^" + to) }))
  })
  await click(ui, /^Review trade/)
}
const query = (url) => Object.fromEntries(new URL(url, base).searchParams)
function shareImage(ui) {
  return ui.container.querySelector('[role="dialog"] img').getAttribute("src")
}
const original = { symbol: "BUSHID0TOADZ7", amount: "13033.333", usd: "0.420" }
const fmt = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })

test("keeping a claim without swapping shares the original claim", async () => {
  const ui = await start()
  await review(ui, "TABOSHI")
  // Merely requesting and reviewing a quote must not change the shared claim.
  assert.deepEqual(query(shareImage(ui)), original)
  await click(ui, "Back to quote")
  await click(ui, "Keep it")
  await click(ui, "Post on X")
  assert.deepEqual(query(new URL(opened[0]).searchParams.get("url")), original)
  assert.equal(globalThis.__claimSwapSent, 0)
})

for (const to of ["TOBY", "TABOSHI", "PATIENCE"]) {
  test(`claim BUSHID0TOADZ7 then swap into ${to} shares the swapped token everywhere`, async () => {
    const initial = claim()
    const ui = await start(initial)
    await review(ui, to)
    await click(ui, "Confirm trade")
    await testing.waitFor(() => ui.getByText("Swap submitted"))
    const { amount, mark, art } = targets[to]
    const expected = { symbol: to, amount: amount.toFixed(3), usd: "0.150" }
    assert.deepEqual(query(shareImage(ui)), expected)

    await click(ui, "Post on X")
    await click(ui, "Cast")
    await click(ui, "Share")
    await click(ui, "Telegram")
    const x = new URL(opened[0]), telegram = new URL(opened[1])
    const shareUrl = x.searchParams.get("url")
    for (const [text, url] of [
      [x.searchParams.get("text"), shareUrl],
      [casts[0].text, casts[0].embeds[0]],
      [shares[0].text, shares[0].url],
      [telegram.searchParams.get("text"), telegram.searchParams.get("url")],
    ]) {
      assert.deepEqual(query(url), expected)
      assert.ok(text.includes(`${mark} ${fmt(amount)} ${to} ($0.150)`), text)
      assert.doesNotMatch(text, /BUSHID0TOADZ7|13,033/)
    }

    const params = query(shareUrl)
    const metadata = await m.generateMetadata({ searchParams: Promise.resolve(params) })
    assert.equal(metadata.title, `${fmt(amount)} ${to} claimed ($0.150)`)
    for (const url of [
      metadata.alternates.canonical,
      metadata.openGraph.url,
      metadata.openGraph.images[0].url,
      metadata.twitter.images[0].url,
      JSON.parse(metadata.other["fc:miniapp"]).imageUrl,
    ]) assert.deepEqual(query(url), expected)

    const page = renderToStaticMarkup(await m.ShareClaimPage({ searchParams: Promise.resolve(params) }))
    assert.ok(page.includes(`src="${art}"`))
    const ogUrl = new URL(metadata.openGraph.images[0].url)
    const request = new Request(ogUrl)
    Object.defineProperty(request, "nextUrl", { value: ogUrl })
    const cardDom = new JSDOM(renderToStaticMarkup((await m.og(request)).element))
    assert.equal(
      cardDom.window.document.querySelector("img").getAttribute("src"),
      `data:image/png;base64,${readFileSync(join(root, "public", art)).toString("base64")}`,
    )
    assert.ok(cardDom.window.document.body.textContent.includes(fmt(amount)))
    cardDom.window.close()

    // Sharing points and the original payout record still refer to the original claim.
    assert.deepEqual(JSON.parse(ui.getByTestId("claim").textContent), initial)
    await click(ui, "Next claim")
    assert.deepEqual(query(shareImage(ui)), original)
  })
}

for (const failure of ["cancelled", "reverted"]) {
  test(`a ${failure} swap keeps sharing the original claim`, async () => {
    setMode(failure)
    const ui = await start()
    await review(ui, "PATIENCE")
    await click(ui, "Confirm trade")
    assert.deepEqual(query(shareImage(ui)), original)
  })
}

for (const scenario of ["requote", "no-receipt"]) {
  test(`sharing uses the signed swap after ${scenario}`, async () => {
    setMode(scenario)
    const ui = await start()
    await review(ui, "PATIENCE")
    await click(ui, "Confirm trade")
    if (scenario === "requote") {
      await click(ui, "Accept new price")
    }
    await testing.waitFor(() => ui.getByText("Swap submitted"))
    const amount = targets.PATIENCE.amount + (scenario === "no-receipt" ? 0.5 : 0)
    const usd = scenario === "no-receipt" ? 0.15 * amount / targets.PATIENCE.amount : 0.15
    assert.deepEqual(query(shareImage(ui)), { symbol: "PATIENCE", amount: amount.toFixed(3), usd: usd.toFixed(3) })
  })
}

test("direct claims of every other reward still share that reward", async () => {
  for (const symbol of ["TOBY", "TABOSHI", "PATIENCE"]) {
    const ui = await start(claim(symbol))
    assert.equal(ui.queryByTestId("claim-trade-suggestion"), null)
    assert.deepEqual(query(shareImage(ui)), { ...original, symbol })
    ui.unmount()
  }
})

test("the confirmation callback also carries a generic swap into BUSHID0TOADZ7", async () => {
  target = "BUSHID0TOADZ7"
  const results = []
  const q = quote(target, "TOBY")
  const ui = testing.render(React.createElement(m.SwapConfirmCard, {
    data: { action: "swapConfirm", ...q, slippageBps: 300, wallet },
    presentation: "claim",
    onConfirmed: (result) => results.push(result),
  }))
  await click(ui, "Confirm trade")
  await testing.waitFor(() => assert.equal(results.length, 1))
  assert.equal(results[0].symbol, "BUSHID0TOADZ7")
  assert.equal(results[0].amount, targets.BUSHID0TOADZ7.amount)
  assert.ok(Math.abs(results[0].usd - 0.15) < 1e-9)
})
