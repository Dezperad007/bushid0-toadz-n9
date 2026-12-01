// Phase B wallet: Send checks, max/gas, transfer encoding, activity normalizing, wiring.
import assert from "node:assert/strict"
import test from "node:test"
import { readFile, readdir } from "node:fs/promises"
import {
  classifyRecipient, parseAmount, formatAmount, gasReserveWei, maxSendable, buildSendTx, checkSend,
  MIN_GAS_RESERVE_WEI, NATIVE, TRANSFER_SELECTOR, ZERO_ADDRESS, DEAD_ADDRESS,
} from "../lib/wallet-send.ts"
import { normalizeBlockscout, normalizeAlchemy, normalizeEtherscan, normalizeMoralis, etherscanList, alchemyTransfers, timeAgo } from "../lib/wallet-activity.ts"
import { classifyRecipientCode, isDelegationCode, needsContractProbe, slotToAddress, ERC1967_IMPLEMENTATION_SLOT } from "../lib/wallet-kind.ts"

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
  assert.match(rec, /classifyRecipientCode/)
  assert.match(rec, /ERC1967_IMPLEMENTATION_SLOT/)
  assert.match(rec, /isContract: kind \? kind\.kind === "contract" : null/)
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
  assert.match(chat, /useAppWallet/)
  assert.match(chat, /onConnect=\{\(\) => appWallet\.requestConnect\(\)\}/)
  assert.match(chat, /const userAddress = appWallet\.address/)
  assert.doesNotMatch(chat, /userDisconnected \? null/)
  assert.doesNotMatch(chat, /directAddress|paramAddress|wagmiAddress/)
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

// Real Base bytecode prefixes read on 2026-12-01.
const CBSW_PROXY = "0x363d3d373d3d363d7f360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc545af43d6000803e6038573d6000fd5b3d6000f3"
const CBSW_IMPL_SLOT = "0x000000000000000000000000000100abaad02f1cfc8bbe32bd5a564817339e72"
const TOKEN_CODE = "0x608060405234801561001057600080fd5b50"

test("smart wallets: 7702, Coinbase Smart Wallet, 4337 accounts and Safes; tokens and routers stay contracts", () => {
  assert.equal(ERC1967_IMPLEMENTATION_SLOT, "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc")
  assert.deepEqual(classifyRecipientCode({ code: "0x" }), { kind: "wallet", label: null })
  assert.deepEqual(classifyRecipientCode({ code: null }), { kind: "wallet", label: null })
  const d7702 = "0xef0100" + "63c0c19a282a1b52b07dd5a65b58948a07dae32b"
  assert.equal(isDelegationCode(d7702), true)
  assert.equal(isDelegationCode("0xef0100abcd"), false)
  assert.equal(needsContractProbe(d7702), false)
  assert.equal(classifyRecipientCode({ code: d7702 }).kind, "delegated")
  assert.equal(slotToAddress(CBSW_IMPL_SLOT), "0x000100abaad02f1cfc8bbe32bd5a564817339e72")
  assert.equal(slotToAddress("0x" + "0".repeat(64)), null)
  // jesse.base.eth: Coinbase Smart Wallet proxy, found by its implementation slot.
  assert.deepEqual(classifyRecipientCode({ code: CBSW_PROXY, implementationSlot: CBSW_IMPL_SLOT, entryPoint: "0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789" }), { kind: "smart-wallet", label: "Coinbase Smart Wallet" })
  // Unknown 4337 account / Safe without token functions.
  assert.equal(classifyRecipientCode({ code: TOKEN_CODE, entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032" }).label, "Smart wallet")
  assert.equal(classifyRecipientCode({ code: TOKEN_CODE, hasThreshold: true }).label, "Safe")
  // TOBY / WETH: token functions answer, so never a wallet, even if something else answers too.
  assert.equal(classifyRecipientCode({ code: TOKEN_CODE, looksLikeToken: true }).kind, "contract")
  assert.equal(classifyRecipientCode({ code: TOKEN_CODE, looksLikeToken: true, entryPoint: FRIEND }).kind, "contract")
  // Kyber router: nothing answers.
  assert.equal(classifyRecipientCode({ code: TOKEN_CODE, implementationSlot: "0x" + "0".repeat(64), entryPoint: null }).kind, "contract")
  assert.equal(classifyRecipientCode({ code: TOKEN_CODE, entryPoint: "0x" + "0".repeat(40) }).kind, "contract")
  // Unknown ERC-1967 implementation alone is not enough.
  assert.equal(classifyRecipientCode({ code: CBSW_PROXY, implementationSlot: "0x" + "0".repeat(24) + "1".repeat(40), looksLikeToken: true }).kind, "contract")
})

test("send checks: smart wallet gets a calm gold note and no tick; the token contract keeps the red warning", () => {
  const sw = checkSend({ ...base, recipientIsContract: false, recipientSmartWallet: "Coinbase Smart Wallet" })
  assert.deepEqual(sw.warnings, [])
  assert.equal(sw.needsAck, false)
  assert.deepEqual(sw.info, ["This is a smart wallet (Coinbase Smart Wallet). Sends to it work like a normal wallet."])
  assert.doesNotMatch(sw.notes.join(" "), /Couldn't check/)
  const safe = checkSend({ ...base, recipientIsContract: false, recipientSmartWallet: "Safe" })
  assert.match(safe.info[0], /smart wallet \(Safe\)/)
  const upgraded = checkSend({ ...base, recipientIsContract: false, recipientSmartWallet: "Upgraded wallet (EIP-7702)" })
  assert.match(upgraded.info[0], /^This is a normal wallet upgraded with smart-wallet features \(EIP-7702\)\. Sends to it work like a normal wallet\.$/)
  assert.equal(upgraded.needsAck, false)
  const tokenSelf = checkSend({ ...base, to: TOBY, recipientIsContract: true, recipientSmartWallet: null })
  assert.equal(tokenSelf.needsAck, true)
  assert.deepEqual(tokenSelf.info, [])
  const contract = checkSend({ ...base, recipientIsContract: true })
  assert.equal(contract.needsAck, true)
  assert.match(contract.warnings[0], /smart contract/)
})

test("activity: Etherscan V2 txlist + tokentx + tokennfttx merge without double rows", () => {
  const txs = [
    { hash: "0xa", from: ME, to: FRIEND, value: "2000000000000000000", timeStamp: "1796100000", isError: "0", txreceipt_status: "1", functionName: "" },
    { hash: "0xb", from: ME, to: TOBY, value: "0", timeStamp: "1796100100", isError: "0", txreceipt_status: "1", functionName: "transfer(address _to, uint256 _value)" },
    { hash: "0xc", from: ME, to: FRIEND, value: "0", timeStamp: "1796090000", isError: "1", txreceipt_status: "0", functionName: "swap(bytes)" },
    { hash: "0xc", from: ME, to: FRIEND, value: "0", timeStamp: "1796090000", isError: "1", txreceipt_status: "0", functionName: "swap(bytes)" },
  ]
  const tok = [{ hash: "0xb", from: ME, to: FRIEND, value: "1500000", tokenSymbol: "USDC", tokenDecimal: "6", contractAddress: "0xusdc", timeStamp: "1796100100", logIndex: "3" }]
  const nft = [{ hash: "0xd", from: FRIEND, to: ME, tokenID: "7", tokenName: "Satoby", tokenSymbol: "", contractAddress: "0xnft", timeStamp: "1796100200", logIndex: "1" }]
  const items = normalizeEtherscan(ME, txs, tok, nft)
  assert.deepEqual(items.map((i) => i.hash), ["0xd", "0xb", "0xa", "0xc"])
  assert.equal(items[0].kind, "nft")
  assert.equal(items[0].asset, "Satoby")
  assert.equal(items[0].direction, "received")
  assert.equal(items[0].amount, "1")
  assert.equal(items[1].amount, "1.5")
  assert.equal(items[1].asset, "USDC")
  assert.equal(items[2].amount, "2")
  assert.equal(items[2].timestamp, new Date(1796100000 * 1000).toISOString())
  assert.equal(items[3].status, "failed")
  assert.equal(items[3].method, "swap")
  assert.deepEqual(etherscanList({ status: "1", message: "OK", result: [1] }), [1])
  assert.deepEqual(etherscanList({ status: "0", message: "No transactions found", result: [] }), [])
  assert.deepEqual(etherscanList({ status: "0", message: "No transactions found", result: "" }), [])
  assert.equal(etherscanList({ status: "0", message: "NOTOK", result: "Invalid API Key" }), null)
})

test("activity route: Blockscout, then Etherscan V2 on Base, then Alchemy; keys never logged or returned", async () => {
  const act = await read("app/api/wallet/activity/route.ts")
  assert.match(act, /chainid=8453/)
  for (const a of ["txlist", "tokentx", "tokennfttx"]) assert.match(act, new RegExp(`get\\("${a}"\\)`))
  assert.match(act, /process\.env\.BASESCAN_API_KEY/)
  const order = ["await blockscout(", "await etherscan(", "await moralis(", "await alchemy("].map((k) => act.indexOf(k))
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), `order ${order}`)
  assert.match(act, /wallets\/\$\{address\}\/history\?chain=base/)
  assert.match(act, /"X-API-Key": key/)
  assert.match(act, /diag\.moralis = /)
  assert.match(act, /alchemyTransfers\(/)
  assert.match(act, /diag\.alchemy = /)
  assert.doesNotMatch(act, /transfers \?\? \[\]/)
  assert.doesNotMatch(act, /console\./)
  assert.doesNotMatch(act, /sources: \{?[^}]*key/i)
})

test("activity: Moralis wallet history rows, spam skipped, failed calls kept", () => {
  const hist = [
    { hash: "0xm1", from_address: FRIEND.toLowerCase(), to_address: TOBY.toLowerCase(), receipt_status: "1", block_timestamp: "2026-12-01T10:00:00.000Z", category: "token receive", method_label: "transfer",
      erc20_transfers: [{ address: TOBY.toLowerCase(), token_symbol: "TOBY", token_decimals: "18", from_address: FRIEND, to_address: ME, value: "2500000000000000000000000", value_formatted: "2500000", log_index: 4, possible_spam: "false" }],
      native_transfers: [], nft_transfers: [] },
    { hash: "0xm2", from_address: ME, to_address: FRIEND, receipt_status: "1", block_timestamp: "2026-12-01T09:00:00.000Z", category: "send",
      erc20_transfers: [], nft_transfers: [], native_transfers: [{ from_address: ME, to_address: FRIEND, value: "5000000000000000", value_formatted: "0.005", token_symbol: "ETH", direction: "outgoing" }] },
    { hash: "0xm3", from_address: ME, to_address: "0x6131b5fae19ea4f9d964eac0408e4408b66337b5", receipt_status: "0", block_timestamp: "2026-11-30T09:00:00.000Z", category: "token swap",
      erc20_transfers: [], nft_transfers: [], native_transfers: [] },
    { hash: "0xm4", from_address: "0xspammer", to_address: ME, receipt_status: "1", block_timestamp: "2026-12-01T11:00:00.000Z", category: "airdrop", possible_spam: true,
      erc20_transfers: [{ address: "0xbad", token_symbol: "FREE", from_address: "0xspammer", to_address: ME, value: "1", possible_spam: true }], native_transfers: [], nft_transfers: [] },
    { hash: "0xm5", from_address: FRIEND, to_address: "0xnft", receipt_status: "1", block_timestamp: "2026-11-29T09:00:00.000Z", category: "nft receive",
      erc20_transfers: [], native_transfers: [], nft_transfers: [{ token_address: "0xnft", token_id: "7", from_address: FRIEND, to_address: ME, amount: "1", token_name: "Satoby", possible_spam: "false", log_index: 1 }] },
  ]
  const items = normalizeMoralis(ME, hist)
  assert.deepEqual(items.map((i) => i.hash), ["0xm1", "0xm2", "0xm3", "0xm5"])
  assert.deepEqual([items[0].direction, items[0].asset, items[0].amount, items[0].kind], ["received", "TOBY", "2500000", "token"])
  assert.deepEqual([items[1].direction, items[1].amount, items[1].kind, items[1].counterparty], ["sent", "0.005", "eth", FRIEND])
  assert.deepEqual([items[2].status, items[2].kind, items[2].method], ["failed", "call", "token swap"])
  assert.deepEqual([items[3].kind, items[3].asset, items[3].direction], ["nft", "Satoby", "received"])
  assert.deepEqual(normalizeMoralis(ME, null), [])
})

test("activity: Alchemy 403, RPC errors and missing transfers are errors, not empty lists", () => {
  const off = alchemyTransfers(403, { jsonrpc: "2.0", error: { code: -32600, message: "BASE_MAINNET is not enabled for this app." } })
  assert.deepEqual(off, { error: "http 403: network not enabled" })
  assert.deepEqual(alchemyTransfers(401, { error: { message: "Invalid API key" } }), { error: "http 401: key rejected" })
  assert.deepEqual(alchemyTransfers(500, {}), { error: "http 500" })
  const rpc = alchemyTransfers(200, { jsonrpc: "2.0", error: { code: -32600, message: "BASE_MAINNET is not enabled for this app." } })
  assert.deepEqual(rpc, { error: "rpc: network not enabled" })
  assert.deepEqual(alchemyTransfers(200, { error: { message: "rate limit exceeded" } }), { error: "rpc: rate limited" })
  assert.deepEqual(alchemyTransfers(200, { error: { message: "something else went wrong" } }), { error: "rpc error" })
  assert.deepEqual(alchemyTransfers(200, { result: {} }), { error: "unexpected response" })
  assert.deepEqual(alchemyTransfers(200, null), { error: "unexpected response" })
  assert.deepEqual(alchemyTransfers(200, { result: { transfers: [] } }), { transfers: [] })
  assert.deepEqual(alchemyTransfers(200, { result: { transfers: [{ hash: "0x1" }] } }), { transfers: [{ hash: "0x1" }] })
})
