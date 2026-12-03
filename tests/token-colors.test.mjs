import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
// token-colors.ts is TypeScript; read it as text and also assert the page wiring.
const colorsSrc = readFileSync(join(root, "lib/token-colors.ts"), "utf8")
const page = readFileSync(join(root, "app/page.tsx"), "utf8")

test("official token fills are the ticker hex values", () => {
  assert.match(colorsSrc, /TOBY: "#4FB4FE"/)
  assert.match(colorsSrc, /TABOSHI: "#B2E9B4"/)
  assert.match(colorsSrc, /PATIENCE: "#FA2323"/)
  assert.match(colorsSrc, /TOBY: "text-\[#4FB4FE\]"/)
  assert.match(colorsSrc, /TABOSHI: "text-\[#B2E9B4\]"/)
  assert.match(colorsSrc, /PATIENCE: "text-\[#FA2323\]"/)
})

test("ticker and wallet panel balances reuse TOKEN_TEXT_CLASS", () => {
  assert.match(page, /import \{ TOKEN_TEXT_CLASS \} from "@\/lib\/token-colors"/)
  assert.match(page, /color: TOKEN_TEXT_CLASS\.TOBY/)
  assert.match(page, /color: TOKEN_TEXT_CLASS\.TABOSHI/)
  assert.match(page, /color: TOKEN_TEXT_CLASS\.PATIENCE/)
  assert.match(page, /currentBalances\.error \? "text-red-400" : TOKEN_TEXT_CLASS\.TOBY/)
  assert.match(page, /currentBalances\.error \? "text-red-400" : TOKEN_TEXT_CLASS\.TABOSHI/)
  assert.match(page, /currentBalances\.error \? "text-red-400" : TOKEN_TEXT_CLASS\.PATIENCE/)
  // ETH and Base stay on their previous colors; labels are uncolored spans.
  assert.match(page, /text-cyan-400/)
  assert.match(page, /text-\[#3B82F6\]/)
  assert.match(page, /<span>TOBY Balance:<\/span>/)
  assert.match(page, /<span>TABOSHI Balance:<\/span>/)
  assert.match(page, /<span>PATIENCE Balance:<\/span>/)
  assert.match(page, /<span>ETH Balance:<\/span>/)
})
