import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const colorsSrc = readFileSync(join(root, "lib/token-colors.ts"), "utf8")
const page = readFileSync(join(root, "app/page.tsx"), "utf8")

test("official source fills include ticker, ETH wordmark and Base Blue hex values", () => {
  assert.match(colorsSrc, /TOBY: "#4FB4FE"/)
  assert.match(colorsSrc, /TABOSHI: "#B2E9B4"/)
  assert.match(colorsSrc, /PATIENCE: "#FA2323"/)
  assert.match(colorsSrc, /ETH: "#8891B1"/)
  assert.match(colorsSrc, /BASE: "#4684FF"/)
  assert.match(colorsSrc, /TOBY: "text-\[#4FB4FE\]"/)
  assert.match(colorsSrc, /TABOSHI: "text-\[#B2E9B4\]"/)
  assert.match(colorsSrc, /PATIENCE: "text-\[#FA2323\]"/)
  assert.match(colorsSrc, /ETH: "text-\[#8891B1\]"/)
  assert.match(colorsSrc, /BASE: "text-\[#4684FF\]"/)
})

test("ticker and wallet panel reuse TOKEN_TEXT_CLASS, including ETH and Base", () => {
  assert.match(page, /import \{ TOKEN_TEXT_CLASS \} from "@\/lib\/token-colors"/)
  assert.match(page, /color: TOKEN_TEXT_CLASS\.TOBY/)
  assert.match(page, /color: TOKEN_TEXT_CLASS\.TABOSHI/)
  assert.match(page, /color: TOKEN_TEXT_CLASS\.PATIENCE/)
  assert.match(page, /TOKEN_TEXT_CLASS\.BASE/)
  assert.match(page, /TOKEN_TEXT_CLASS\.ETH/)
  assert.match(page, /currentBalances\.error \? "text-red-400" : TOKEN_TEXT_CLASS\.TOBY/)
  assert.match(page, /currentBalances\.error \? "text-red-400" : TOKEN_TEXT_CLASS\.TABOSHI/)
  assert.match(page, /currentBalances\.error \? "text-red-400" : TOKEN_TEXT_CLASS\.PATIENCE/)
  // Labels stay uncolored; the ETH and Base *values* use the shared classes.
  assert.match(page, /<span>TOBY Balance:<\/span>/)
  assert.match(page, /<span>TABOSHI Balance:<\/span>/)
  assert.match(page, /<span>PATIENCE Balance:<\/span>/)
  assert.match(page, /<span>ETH Balance:<\/span>/)
  assert.match(page, /<span>Network:<\/span>/)
  // The wallet-panel ETH/Base values must not keep the old cyan / Tailwind blue.
  const will = page.slice(page.indexOf('aria-label="Your Will"'), page.indexOf("h-px w-full bg-[#3B82F6]/30"))
  assert.match(will, /TOKEN_TEXT_CLASS\.ETH/)
  assert.match(will, /TOKEN_TEXT_CLASS\.BASE/)
  assert.doesNotMatch(will, /text-cyan-400/)
  assert.doesNotMatch(will, /text-\[#3B82F6\]/)
})
