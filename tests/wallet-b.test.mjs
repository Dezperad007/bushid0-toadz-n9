// Phase B wallet: Send checks, max/gas, transfer encoding, activity normalizing, wiring.
import assert from "node:assert/strict"
import test from "node:test"
import { readFile, readdir } from "node:fs/promises"
import {
  classifyRecipient, parseAmount, formatAmount, gasReserveWei, maxSendable, buildSendTx, checkSend,
  MIN_GAS_RESERVE_WEI, NATIVE, TRANSFER_SELECTOR, ZERO_ADDRESS, DEAD_ADDRESS,
} from "../lib/wallet-send.ts"
import { normalizeBlockscout, normalizeAlchemy, timeAgo } from "../lib/wallet-activity.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")
const ME = "0x1111111111111111111111111111111111111111"
const FRIEND = "0x2222222222222222222222222222222222222222"
const TOBY = "0xb8D98a102b0079B69FFbc760C8d857A31653e56e"

test("recipient: addresses, names and helpful errors", () => {
  assert.deepEqual(classifyRecipient("  " + FRIEND + " "), { kind: "address", address: FRIEND })
  assert.deepEqual(classifyRecipient("jesse.base.eth"), { kind: "name", name: "jesse.base.eth" })
  assert.deepEqual(classifyRecipient("Vitalik.ETH"), { kind: "name", name: "vitalik.eth" })
  assert.equal(classifyRecipient("").kind, "empty")
  assert.match(classifyRecipient("0x" + "a".repeat(64)).reason, /transaction hash/)
  assert.match(classifyRecipient("0x1234").reason, /40 characters/)
  assert.match(classifyRecipient("bob").reason, /\.eth/)
})

test("amounts: exact parsing, no float drift, decimals respected", () => {
  assert.equal(parseAmount("0.1", 18), 100000000000000000n)
  assert.equal(parseAmount("1,000.5", 6), 1000500000n)
  assert.equal(parseAmount("0", 18), null)
  assert.equal(parseAmount("1.0000001", 6), null)
  assert.equal(parseAmount("abc", 18), null)
  assert.equal(parseAmount(".", 18), null)
  assert.equal(formatAmount(1234500000n, 6), "1234.5")
})

test("max keeps ETH for the fee; tokens send in full", () => {
  assert.equal(gasReserveWei(null, true), MIN_GAS_RESERVE_WEI)
  const big = 10_000_000_000n // 10 gwei
  assert.equal(gasReserveWei(big, true), big * 21000n * 3n)
  const bal = 10n ** 17n
  assert.equal(maxSendable(bal, true, MIN_GAS_RESERVE_WEI), bal - MIN_GAS_RESERVE_WEI)
  assert.equal(maxSendable(5n, true, MIN_GAS_RESERVE_WEI), 0n)
  assert.equal(maxSendable(777n, false, MIN_GAS_RESERVE_WEI), 777n)
})

test("unsigned transfer: ETH value, or ERC-20 transfer(to, amount) on the token", () => {
  const eth = buildSendTx({ tokenAddress: NATIVE, to: FRIEND, amountRaw: 255n })
  assert.deepEqual(eth, { to: FRIEND, data: "0x", value: "0xff" })
  const tok = buildSendTx({ tokenAddress: TOBY, to: FRIEND, amountRaw: 1n })
  assert.equal(tok.to, TOBY)
  assert.equal(tok.value, "0x0")
  assert.equal(tok.data, TRANSFER_SELECTOR + FRIEND.slice(2).padStart(64, "0") + "1".padStart(64, "0"))
  assert.throws(() => buildSendTx({ tokenAddress: NATIVE, to: "0x12", amountRaw: 1n }))
  assert.throws(() => buildSendTx({ tokenAddress: NATIVE, to: FRIEND, amountRaw: 0n }))
})

const base = { from: ME, to: FRIEND, tokenAddress: TOBY, tokenSymbol: "TOBY", amountRaw: 10n, balanceRaw: 100n, ethBalanceRaw: 10n ** 16n, reserveWei: MIN_GAS_RESERVE_WEI, recipientIsContract: false }

test("send checks: errors block, warnings need a tick", () => {
  const ok = checkSend(base)
  assert.deepEqual(ok.errors, [])
  assert.equal(ok.needsAck, false)
  assert.match(ok.notes.join(" "), /can't be reversed/)
  assert.match(checkSend({ ...base, amountRaw: 101n }).errors[0], /don't have that much TOBY/)
  assert.match(checkSend({ ...base, ethBalanceRaw: 0n }).errors[0], /ETH on Base to pay the network fee/)
  assert.match(checkSend({ ...base, tokenAddress: NATIVE, tokenSymbol: "ETH", amountRaw: 10n ** 16n, balanceRaw: 10n ** 16n }).errors[0], /Leave a little ETH/)
  assert.match(checkSend({ ...base, to: ZERO_ADDRESS }).errors[0], /zero address/)
  const own = checkSend({ ...base, to: TOBY.toLowerCase() })
  assert.equal(own.needsAck, true)
  assert.match(own.warnings[0], /TOBY token contract itself/)
  const contract = checkSend({ ...base, recipientIsContract: true })
  assert.equal(contract.needsAck, true)
  assert.match(contract.warnings[0], /smart contract/)
  assert.match(checkSend({ ...base, to: DEAD_ADDRESS }).warnings[0], /burn address/)
  assert.match(checkSend({ ...base, to: ME }).notes[0], /your own address/)
  assert.match(checkSend({ ...base, recipientIsContract: null }).notes.join(" "), /Couldn't check/)
})

test("activity: Blockscout and Alchemy normalize to one list, newest first, no double rows", () => {
  const txs = [
    { hash: "0xa", from: { hash: ME }, to: { hash: FRIEND }, value: "1000000000000000000", timestamp: "2026-11-30T10:00:00Z", status: "ok" },
    { hash: "0xb", from: { hash: ME }, to: { hash: TOBY }, value: "0", timestamp: "2026-11-30T11:00:00Z", status: "ok", method: "transfer" },
    { hash: "0xc", from: { hash: ME }, to: { hash: FRIEND }, value: "0", timestamp: "2026-11-30T09:00:00Z", status: "error", method: "swapExactTokens" },
  ]
  const transfers = [
    { transaction_hash: "0xb", from: { hash: ME }, to: { hash: FRIEND }, token: { symbol: "TOBY", decimals: "18", type: "ERC-20" }, total: { value: "5000000000000000000", decimals: "18" }, timestamp: "2026-11-30T11:00:00Z" },
    { tx_hash: "0xd", from: { hash: FRIEND }, to: { hash: ME }, token: { symbol: "LEAF", type: "ERC-1155" }, total: { value: "2" }, timestamp: "2026-11-30T12:00:00Z" },
  ]
  const items = normalizeBlockscout(ME, txs, transfers)
  assert.deepEqual(items.map((i) => i.hash), ["0xd", "0xb", "0xa", "0xc"])
  assert.equal(items[0].direction, "received")
  assert.equal(items[0].kind, "nft")
  assert.equal(items[1].amount, "5")
  assert.equal(items[1].asset, "TOBY")
  assert.equal(items[2].amount, "1")
  assert.equal(items[3].status, "failed")
  const al = normalizeAlchemy(ME, [
    { hash: "0x1", from: ME, to: FRIEND, asset: "ETH", value: 0.5, category: "external", metadata: { blockTimestamp: "2026-11-29T00:00:00Z" } },
    { hash: "0x1", from: ME, to: FRIEND, asset: "ETH", value: 0.5, category: "external", metadata: { blockTimestamp: "2026-11-29T00:00:00Z" } },
  ])
  assert.equal(al.length, 1)
  assert.equal(al[0].direction, "sent")
  assert.equal(timeAgo("2026-11-30T10:00:00Z", Date.parse("2026-11-30T12:00:00Z")), "2h ago")
})

test("routes: activity and recipient are read-only and rate limited", async () => {
  const limits = await read("lib/route-rate-limit.ts")
  assert.match(limits, /"wallet-activity"/)
  assert.match(limits, /"wallet-recipient"/)
  const act = await read("app/api/wallet/activity/route.ts")
  const rec = await read("app/api/wallet/recipient/route.ts")
  assert.match(act, /limitRoute\(req, "wallet-activity"\)/)
  assert.match(rec, /limitRoute\(req, "wallet-recipient"\)/)
  for (const src of [act, rec]) {
    assert.doesNotMatch(src, /sendTransaction|sendRawTransaction|privateKey|PRIVATE_KEY|DISTRIBUTION/i)
    assert.doesNotMatch(src, /export async function POST/)
  }
  assert.match(rec, /isAddress\(r\.address, \{ strict: true \}\)/)
  assert.match(rec, /0xef0100/)
})

test("key export only through Privy's own UI; the app never touches a key", async () => {
  const bridge = await read("components/privy/privy-bridge.tsx")
  assert.match(bridge, /useExportWallet/)
  assert.match(bridge, /exportWallet\(\{ address: activeWallet\.address \}\)/)
  assert.match(bridge, /canExportKey = isConnected && !!activeWallet && isEmbeddedWallet/)
  const dir = new URL("../components/wallet/", import.meta.url)
  const NEW = ["qr-code.tsx", "types.ts", "wallet-activity.tsx", "wallet-backup.tsx", "wallet-home.tsx", "wallet-panel.tsx", "wallet-receive.tsx", "wallet-send.tsx", "wallet-ui.tsx", "wallet-welcome.tsx"]
  const present = await readdir(dir)
  for (const f of NEW) {
    assert.ok(present.includes(f), `${f} exists`)
    const src = await readFile(new URL(f, dir), "utf8")
    assert.doesNotMatch(src, /privateKey|mnemonic|seedPhrase|eth_sign\b|personal_sign/i, `${f} must not handle keys`)
    assert.doesNotMatch(src, /purple|violet|#8A63D2/i, `${f}: no purple`)
    assert.doesNotMatch(src, /\b(tracker|dice|rolls?|rolled)\b|🎲/i, `${f}: banned words`)
  }
})

test("chat: Wallet tab first, welcome when not connected, chat still reachable", async () => {
  const chat = await read("components/toad-agent-chat.tsx")
  assert.match(chat, /type TabType = "wallet" \| "chat" \| "trade" \| "army"/)
  assert.match(chat, /\{ id: "wallet", label: "Wallet", Icon: Wallet \},\s*\{ id: "chat", label: "Chat"/)
  assert.match(chat, /<WalletWelcome/)
  assert.match(chat, /onAsk=\{\(\) => setActiveTab\("chat"\)\}/)
  assert.match(chat, /onSwap=\{\(\) => setActiveTab\("trade"\)\}/)
  // Tab bar: 4 equal columns, labels can't push past the panel edge at 360px.
  assert.match(chat, /role="tablist"[^>]*grid grid-cols-4/)
  assert.match(chat, /min-w-0 flex-col[^`]*text-\[11px\]/)
  assert.match(chat, /max-w-full truncate whitespace-nowrap/)
  // Wallet screen fills only the space under the header and scrolls clear of the safe area.
  assert.match(chat, /<div className="min-h-0 flex-1">\s*<WalletPanel/)
  const panel = await read("components/wallet/wallet-panel.tsx")
  assert.match(panel, /env\(safe-area-inset-bottom\)/)
  assert.match(panel, /overflow-y-auto/)
  assert.match(panel, /prepareSigner\(sdk, address\)/)
  const send = await read("components/wallet/wallet-send.tsx")
  assert.match(send, /checks\.needsAck && !ack/)
  assert.match(send, /Nothing moves until you approve it/)
})
