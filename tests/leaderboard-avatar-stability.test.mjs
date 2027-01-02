import assert from "node:assert/strict"
import { after, before, afterEach, test } from "node:test"
import { build } from "esbuild"
import { JSDOM } from "jsdom"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"

const root = resolve(fileURLToPath(new URL("..", import.meta.url)))
const out = resolve(root, ".next", "leaderboard-avatar-test", `run-${process.pid}`)
let React, testing, dom, m, fetches = 0
const originalFetch = globalThis.fetch

before(async () => {
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, "fixture.ts"), `
    export { UserIdentity } from "test-root/components/user-identity"
    export { CycleLeaderboardPanel } from "test-root/components/cycle-leaderboard-panel"
    export { defaultCycle1, timeRemaining } from "test-root/lib/tournament-cycles"
  `)
  await build({
    entryPoints: [join(out, "fixture.ts")], outfile: join(out, "fixture.cjs"), bundle: true,
    platform: "node", format: "cjs", jsx: "automatic", packages: "external",
    alias: { "test-root": root, "@": root },
    plugins: [{ name: "stub-share", setup(api) {
      api.onResolve({ filter: /cycle-share-trigger$/ }, () => ({ path: "share", namespace: "test" }))
      api.onLoad({ filter: /.*/, namespace: "test" }, () => ({
        contents: "export function CycleShareTrigger() { return null }", loader: "js",
      }))
    } }],
    logLevel: "silent",
  })
  dom = new JSDOM('<div id="root"></div>', { url: "https://bushidotoadz.world/leaderboard?tab=cycle", pretendToBeVisual: true })
  for (const key of ["window", "document", "navigator", "location", "Event", "MouseEvent", "Node", "HTMLElement", "MutationObserver"]) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] })
  }
  React = await import("react")
  testing = await import("@testing-library/react/dist/index.js")
  m = createRequire(import.meta.url)(join(out, "fixture.cjs"))
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => testing.cleanup())
after(() => {
  globalThis.fetch = originalFetch
  dom?.window.close()
  rmSync(out, { recursive: true, force: true })
})

async function collect(container, action) {
  const mutations = []
  const observer = new MutationObserver(records => mutations.push(...records))
  observer.observe(container, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "srcset"] })
  try {
    await action()
    mutations.push(...observer.takeRecords())
  } finally {
    observer.disconnect()
  }
  return mutations.filter(r => r.type === "attributes"
    ? r.target.tagName === "IMG"
    : [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 && (n.matches("img") || n.querySelector("img"))))
}

test("Cycle countdown rerenders keep every avatar loaded", async () => {
  const now = Date.now()
  const cycle = { ...m.defaultCycle1(), status: "active", startsAt: new Date(now - 60000).toISOString(), endsAt: new Date(now + 86400000).toISOString() }
  const users = [
    { fid: 1, username: "first", displayName: "First", pfpUrl: "https://imagedelivery.net/example/first/original", points: 280, rank: 1 },
    { fid: 2, username: "second", displayName: "Second", pfpUrl: "https://example.com/pfp/second.png", points: 163, rank: 2 },
    { fid: 3, username: "third", displayName: "Third", points: 50, rank: 3 },
  ]
  const board = { cycle, state: "active", countdown: { ...m.timeRemaining(cycle), display: "initial countdown" }, potDisplay: "$111.11", payouts: [], users, totalUsers: 3, source: "test" }
  fetches = 0
  globalThis.fetch = async () => {
    fetches++
    return { ok: true, json: async () => board }
  }
  const intervals = new Map()
  const originalSet = dom.window.setInterval
  const originalClear = dom.window.clearInterval
  let nextId = 1000000
  dom.window.setInterval = (fn, delay) => {
    const id = ++nextId
    intervals.set(id, { fn, delay })
    return id
  }
  dom.window.clearInterval = id => { intervals.delete(id) }
  try {
    const ui = testing.render(React.createElement(m.CycleLeaderboardPanel, { sdk: null, isLoggedIn: false, currentFid: null }))
    await testing.act(async () => { await Promise.resolve() })
    const images = [...ui.container.querySelectorAll("img")]
    assert.deepEqual(images.map(i => i.getAttribute("src")), users.slice(0, 2).map(u => u.pfpUrl))
    const mutations = await collect(ui.container, async () => {
      for (let i = 0; i < 3; i++) {
        await testing.act(async () => {
          for (const { fn, delay } of [...intervals.values()]) if (delay === 1000) fn()
        })
      }
    })
    assert.doesNotMatch(ui.container.textContent, /initial countdown/)
    assert.match(ui.container.textContent, /Seals in/)
    assert.equal(mutations.length, 0)
    assert.deepEqual([...ui.container.querySelectorAll("img")], images)
    assert.equal(fetches, 1)
    assert.match(ui.container.textContent, /280/)
    assert.match(ui.container.textContent, /163/)
  } finally {
    testing.cleanup()
    dom.window.setInterval = originalSet
    dom.window.clearInterval = originalClear
    globalThis.fetch = originalFetch
  }
})

test("avatars still show a genuinely changed picture and keep the error fallback", async () => {
  const ui = testing.render(React.createElement(m.UserIdentity, { fid: 1, displayName: "First", pfpUrl: "https://example.com/a.png" }))
  ui.rerender(React.createElement(m.UserIdentity, { fid: 1, displayName: "Renamed", pfpUrl: "https://example.com/a.png" }))
  ui.rerender(React.createElement(m.UserIdentity, { fid: 1, displayName: "Renamed", pfpUrl: "https://example.com/b.png" }))
  assert.equal(ui.container.querySelector("img").getAttribute("src"), "https://example.com/b.png")
  testing.fireEvent.error(ui.container.querySelector("img"))
  assert.equal(ui.container.querySelector("img"), null)
  assert.match(ui.container.textContent, /🌀/)
  const missing = testing.render(React.createElement(m.UserIdentity, { fid: 2 }))
  assert.equal(missing.container.querySelector("img"), null)
  assert.match(missing.container.textContent, /🌀/)
})
