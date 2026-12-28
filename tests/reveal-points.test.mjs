import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

test("Reveal asks a wallet user to sign in again and still shows points if the follow-up read fails", async () => {
  const page = await read("app/page.tsx")
  const start = page.indexOf("const handleReveal")
  const block = page.slice(start, page.indexOf("const loreShareUrl"))
  assert.match(block, /ensureWalletSessionForPoints\(currentAddress, true\)/)
  assert.match(block, /setPointsRevealed\(true\)/)
  assert.match(block, /activityResult\.availablePoints/)
  assert.match(block, /Points couldn't be revealed/)
  assert.match(page, /retryDeclined/)
  assert.match(page, /if \(retryDeclined\) walletSessionDeclinedRef\.current = false/)
})

test("points stay hidden behind Reveal until a balance is loaded", async () => {
  const page = await read("app/page.tsx")
  assert.match(page, /Tap Reveal to see your points!/)
  assert.match(page, /!pointsRevealed && \(wallet\.isConnected \|\| isAuthenticated\)/)
  const main = page.slice(page.indexOf("MAIN UI"))
  assert.match(main, /pointsToast/)
})
