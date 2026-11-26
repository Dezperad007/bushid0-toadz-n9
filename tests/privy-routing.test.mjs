import assert from "node:assert/strict"
import test from "node:test"
import { choosePrivyWallet } from "../lib/privy/selection.ts"
import { resolvePrivyRoutingMode } from "../lib/privy/routing-mode.ts"

test("unconfigured app is legacy immediately, with no probing gate", () => {
  assert.equal(resolvePrivyRoutingMode(false, false, false), "legacy")
})
test("configured app never mounts Privy in Farcaster/Base mini apps", () => {
  assert.equal(resolvePrivyRoutingMode(true, false, true), "pending")
  assert.equal(resolvePrivyRoutingMode(true, true, true), "legacy")
  assert.equal(resolvePrivyRoutingMode(true, true, false), "privy")
})
const A = { address: `0x${"a".repeat(40)}`, connectedAt: 5000, isEmbedded: false }
const B = { address: `0x${"b".repeat(40)}`, connectedAt: 4000, isEmbedded: false }
test("a remembered wallet survives reconnect and newly connected B takes over", () => {
  assert.equal(choosePrivyWallet([B, { ...A, connectedAt: 4900 }], { currentAddress: A.address, rememberedAddress: A.address, now: 10_000 })?.address, A.address)
  assert.equal(choosePrivyWallet([{ ...B, connectedAt: 9999 }], { currentAddress: null, rememberedAddress: A.address, now: 10_000 })?.address, B.address)
  assert.equal(choosePrivyWallet([{ ...A, connectedAt: 9999 }, { ...B, connectedAt: 4000 }], { currentAddress: null, rememberedAddress: A.address, now: 10_000 })?.address, A.address)
  assert.equal(choosePrivyWallet([B, A], { currentAddress: null, rememberedAddress: A.address, now: 10_000 })?.address, A.address)
  assert.equal(choosePrivyWallet([{ ...B, connectedAt: 9999 }, A], { currentAddress: null, rememberedAddress: A.address, now: 10_000 })?.address, B.address)
})
test("A-B-A keeps old session callbacks unable to select a disconnected address", () => {
  const wallets = [B, A]
  assert.equal(choosePrivyWallet(wallets, { currentAddress: B.address, rememberedAddress: A.address, now: 100_000 })?.address, B.address)
  assert.equal(choosePrivyWallet(wallets, { currentAddress: A.address, rememberedAddress: B.address, now: 200_000 })?.address, A.address)
})

test("accountsChanged: when the selected address leaves the connector, follow the replacement", () => {
  const C = { address: `0x${"c".repeat(40)}`, connectedAt: 9_900, isEmbedded: false }
  // A was selected, the connector switched A -> C.
  assert.equal(choosePrivyWallet([C, B], { currentAddress: A.address, rememberedAddress: A.address, now: 10_000 })?.address, C.address)
  // The still-selected address stays selected when it is still in the list.
  assert.equal(choosePrivyWallet([C, A], { currentAddress: A.address, rememberedAddress: A.address, now: 10_000 })?.address, A.address)
})
