/** Every rune claim reward keeps its own token through the reveal, sharing, and link previews. */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { build } from "esbuild"
import { JSDOM } from "jsdom"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const base = "https://bushidotoadz.world"
const out = resolve(root, ".next", "claim-share-tokens-test", `run-${process.pid}`)
const tokens = [
  ["TOBY", "TOBY", "/tokens/toby.png", "The Blue Spirit leaps forth", "🟦"],
  ["TABOSHI", "TABOSHI", "/tokens/taboshi-leaf.png", "The Green Essence of growth", "🍃"],
  ["Taboshi", "TABOSHI", "/tokens/taboshi-leaf.png", "The Green Essence of growth", "🍃"],
  ["PATIENCE", "PATIENCE", "/tokens/patience-triangle.png", "The impossible angle rewards the patient", "🔺"],
  ["BUSHID0TOADZ7", "BUSHID0TOADZ7", "/tokens/bushid0toadz7.png", "The sacred sigil of the Toadz", "🌀"],
  ["bushidotoadz7", "BUSHID0TOADZ7", "/tokens/bushid0toadz7.png", "The sacred sigil of the Toadz", "🌀"],
]
let React, testing, renderToStaticMarkup, dom, m
const opened = []

before(async () => {
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, "fixture.ts"), `
    export * from "test-root/lib/claim-share"
    export { ClaimShareModal } from "test-root/components/claim-share-modal"
    export { TokenClaimReveal } from "test-root/components/token-claim-reveal"
    export { default as ShareClaimPage, generateMetadata } from "test-root/app/share/claim/page"
    export { GET as og } from "test-root/app/share/claim/og/route"
    export { GET as legacy } from "test-root/app/api/claim-image/route"
  `)
  await build({
    entryPoints: [join(out, "fixture.ts")], outfile: join(out, "fixture.cjs"), bundle: true,
    platform: "node", format: "cjs", jsx: "automatic", packages: "external",
    alias: { "test-root": root, "@": root },
    plugins: [{ name: "capture-og", setup(api) {
      api.onResolve({ filter: /^next\/og$/ }, () => ({ path: "og", namespace: "test" }))
      api.onLoad({ filter: /.*/, namespace: "test" }, () => ({
        contents: "export class ImageResponse { constructor(element, options) { this.element = element; this.options = options } }",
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
  React = await import("react")
  testing = await import("@testing-library/react/dist/index.js")
  ;({ renderToStaticMarkup } = await import("react-dom/server"))
  m = createRequire(import.meta.url)(join(out, "fixture.cjs"))
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

after(() => {
  testing?.cleanup()
  dom?.window.close()
  rmSync(out, { recursive: true, force: true })
})

function queryOf(url) {
  return Object.fromEntries(new URL(url, base).searchParams)
}

function assertToken(url, expected) {
  assert.equal(queryOf(url).symbol, expected, String(url))
}

test("claim share token tests cover every possible claim reward", () => {
  assert.deepEqual([...new Set(tokens.map((t) => t[1]))].sort(), [...readFileSync(join(root, "lib/claim-eligibility.ts"), "utf8").match(/export const CLAIM_TOKENS = [\s\S]*?as const/)[0].matchAll(/^\s{2}(\w+): \{/gm)].map((match) => match[1]).sort())
})

for (const [input, expected, art, tagline, mark] of tokens) {
  test(`claim reveal, X, Cast, Share and link previews show ${expected} for ${input}`, async () => {
    const amount = 1.234
    const usd = 0.17
    const title = `1.234 ${expected} claimed ($0.170)`
    opened.length = 0
    const casts = []
    const shares = []
    let copied = ""
    Object.defineProperty(dom.window.navigator, "share", {
      configurable: true, value: async (data) => { shares.push(data) },
    })
    Object.defineProperty(dom.window.navigator, "clipboard", {
      configurable: true, value: { writeText: async (text) => { copied = text } },
    })

    assert.ok(existsSync(join(root, "public", art)))
    const reveal = renderToStaticMarkup(React.createElement(m.TokenClaimReveal, { symbol: input, amount, usdValue: usd }))
    assert.ok(reveal.includes(`src="${art}"`))
    assert.ok(reveal.includes(expected))
    assert.ok(reveal.includes(tagline))

    const ui = testing.render(React.createElement(m.ClaimShareModal, {
      isOpen: true, onClose() {}, symbol: input, amount, usd,
      onCast: async (text, embeds) => { casts.push({ text, embeds }); return true },
    }))
    const image = ui.container.querySelector("img")
    assertToken(image.getAttribute("src"), expected)
    assert.equal(image.getAttribute("alt"), `${expected} claim card`)

    const click = async (name) => {
      await testing.act(async () => { testing.fireEvent.click(ui.getByRole("button", { name })) })
    }
    await click("Post on X")
    await click("Cast")
    await click("Share")
    await click("Telegram")

    const x = new URL(opened[0])
    const telegram = new URL(opened[1])
    const shareUrl = x.searchParams.get("url")
    assert.equal(new URL(shareUrl).pathname, "/share/claim")
    const payloads = [
      [x.searchParams.get("text"), shareUrl],
      [casts[0].text, casts[0].embeds[0]],
      [shares[0].text, shares[0].url],
      [telegram.searchParams.get("text"), telegram.searchParams.get("url")],
    ]

    // External Farcaster composer fallback and copy fallback.
    ui.unmount()
    const fallback = testing.render(React.createElement(m.ClaimShareModal, {
      isOpen: true, onClose() {}, symbol: input, amount, usd,
    }))
    await testing.act(async () => { testing.fireEvent.click(fallback.getByRole("button", { name: "Cast" })) })
    const composer = new URL(opened[2])
    payloads.push([composer.searchParams.get("text"), composer.searchParams.get("embeds[]")])
    Object.defineProperty(dom.window.navigator, "share", { configurable: true, value: undefined })
    fallback.unmount()
    const copyUi = testing.render(React.createElement(m.ClaimShareModal, {
      isOpen: true, onClose() {}, symbol: input, amount, usd,
    }))
    await testing.act(async () => { testing.fireEvent.click(copyUi.getByRole("button", { name: "Copy" })) })
    const copyUrl = copied.split("\n").at(-1)
    payloads.push([copied, copyUrl])
    copyUi.unmount()

    for (const [text, url] of payloads) {
      assert.ok(text.includes(`${mark} 1.234 ${expected} ($0.170)`), text)
      assertToken(url, expected)
      if (expected !== "TOBY") assert.doesNotMatch(text, /\bTOBY\b/)
    }

    // Both the modal-generated URL and a direct URL must produce matching previews.
    for (const params of [queryOf(shareUrl), { symbol: input, amount: "1.234", usd: "0.170" }]) {
      const metadata = await m.generateMetadata({ searchParams: Promise.resolve(params) })
      assert.equal(metadata.title, title)
      assert.equal(metadata.openGraph.title, title)
      assert.equal(metadata.twitter.title, title)
      assert.equal(metadata.description, `${tagline}. Claim your own elemental tokens on BushidØ Toadz.`)
      assert.equal(metadata.openGraph.images[0].alt, `${title} on BushidØ Toadz`)
      assertToken(metadata.alternates.canonical, expected)
      assertToken(metadata.openGraph.url, expected)
      assertToken(metadata.twitter.images[0].url, expected)
      assertToken(JSON.parse(metadata.other["fc:miniapp"]).imageUrl, expected)
      assertToken(JSON.parse(metadata.other["fc:frame"]).imageUrl, expected)
      assertToken(metadata.other["fc:frame:image"], expected)
      const ogUrl = metadata.openGraph.images[0].url
      assertToken(ogUrl, expected)

      const page = await m.ShareClaimPage({ searchParams: Promise.resolve(params) })
      const html = renderToStaticMarkup(page)
      const pageDom = new JSDOM(html)
      const imgs = [...pageDom.window.document.querySelectorAll("img")]
      assertToken(imgs[0].getAttribute("src"), expected)
      assert.equal(imgs[0].getAttribute("alt"), `${title} on BushidØ Toadz`)
      assert.equal(imgs[1].getAttribute("src"), art)
      assert.equal(imgs[1].getAttribute("alt"), `${expected} token`)
      pageDom.window.close()

      for (const handler of [m.og, m.legacy]) {
        const url = new URL(ogUrl)
        const request = new Request(url)
        Object.defineProperty(request, "nextUrl", { value: url })
        const response = await handler(request)
        const card = renderToStaticMarkup(response.element)
        const cardDom = new JSDOM(card)
        const cardImage = cardDom.window.document.querySelector("img")
        assert.equal(cardImage.getAttribute("src"), `data:image/png;base64,${readFileSync(join(root, "public", art)).toString("base64")}`)
        assert.ok(cardDom.window.document.body.textContent.includes(expected))
        assert.ok(cardDom.window.document.body.textContent.includes(tagline))
        cardDom.window.close()
      }
    }
  })
}

test("consecutive claims do not reuse the previous claim's token", () => {
  const props = { isOpen: true, onClose() {}, amount: 2, usd: 0.1 }
  opened.length = 0
  const ui = testing.render(React.createElement(m.ClaimShareModal, { ...props, symbol: "TABOSHI" }))
  for (const [input, expected] of [...tokens, ["UNKNOWN", "TOBY"]]) {
    ui.rerender(React.createElement(m.ClaimShareModal, { ...props, symbol: input }))
    testing.fireEvent.click(ui.getByRole("button", { name: "Post on X" }))
    assertToken(new URL(opened.at(-1)).searchParams.get("url"), expected)
    assertToken(ui.container.querySelector("img").getAttribute("src"), expected)
  }
  ui.unmount()
})
