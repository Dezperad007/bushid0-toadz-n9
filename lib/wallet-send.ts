/**
 * Pure helpers for the wallet Send screen: recipient parsing, amount parsing,
 * max/gas handling, the unsigned transfer, and the pre-send checks.
 * Nothing here signs: the user's own wallet signs the transaction it is handed.
 * No imports, so node tests can load it directly.
 */

export const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"
export const DEAD_ADDRESS = "0x000000000000000000000000000000000000dead"
/** ERC-20 transfer(address,uint256). */
export const TRANSFER_SELECTOR = "0xa9059cbb"
/** Gas limits used for the fee estimate and the Max reserve (Base). */
export const GAS_LIMIT_ETH = 21_000n
export const GAS_LIMIT_TOKEN = 90_000n
/** Floor for the ETH kept back for fees (covers the small L1 data fee on Base). */
export const MIN_GAS_RESERVE_WEI = 20_000_000_000_000n // 0.00002 ETH

export type Recipient =
  | { kind: "address"; address: string }
  | { kind: "name"; name: string }
  | { kind: "empty" }
  | { kind: "invalid"; reason: string }

const HEX40 = /^0x[0-9a-fA-F]{40}$/

/** Classify what the user typed. Names are .eth / .base.eth (resolved by the server). */
export function classifyRecipient(input: string): Recipient {
  const v = (input ?? "").trim()
  if (!v) return { kind: "empty" }
  if (HEX40.test(v)) return { kind: "address", address: v }
  if (/^0x[0-9a-fA-F]{64}$/.test(v)) return { kind: "invalid", reason: "That looks like a transaction hash, not a wallet address." }
  if (/^0x[0-9a-fA-F]*$/i.test(v)) return { kind: "invalid", reason: "A Base address is 0x followed by 40 characters. Check for a missing or extra character." }
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/i.test(v)) return { kind: "name", name: v.toLowerCase() }
  return { kind: "invalid", reason: "Paste a 0x address, or a name ending in .eth or .base.eth." }
}

/** Parse a typed amount into base units. Returns null when it is not a clean positive number. */
export function parseAmount(input: string, decimals: number): bigint | null {
  const s = (input ?? "").trim().replace(/,/g, "")
  if (!/^\d*\.?\d*$/.test(s) || s === "" || s === ".") return null
  const [whole = "0", frac = ""] = s.split(".")
  if (frac.length > decimals) return null
  const raw = BigInt((whole || "0") + frac.padEnd(decimals, "0"))
  return raw > 0n ? raw : null
}

export function formatAmount(raw: bigint, decimals: number, maxFrac = 6): string {
  const base = 10n ** BigInt(decimals)
  const whole = raw / base
  const frac = (raw % base).toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "")
  return frac ? `${whole}.${frac}` : whole.toString()
}

/** ETH to keep back for the fee: 3x the current estimate, never below the floor. */
export function gasReserveWei(gasPriceWei: bigint | null | undefined, isNative: boolean): bigint {
  if (!gasPriceWei || gasPriceWei <= 0n) return MIN_GAS_RESERVE_WEI
  const est = gasPriceWei * (isNative ? GAS_LIMIT_ETH : GAS_LIMIT_TOKEN) * 3n
  return est > MIN_GAS_RESERVE_WEI ? est : MIN_GAS_RESERVE_WEI
}

/** The most the user can send: all of a token, or ETH minus the fee reserve. */
export function maxSendable(balanceRaw: bigint, isNative: boolean, reserveWei: bigint): bigint {
  if (!isNative) return balanceRaw
  return balanceRaw > reserveWei ? balanceRaw - reserveWei : 0n
}

export function isNativeToken(address: string | null | undefined): boolean {
  return !address || address.toLowerCase() === NATIVE
}

/** The unsigned transaction the wallet is asked to sign. */
export function buildSendTx(p: { tokenAddress: string; to: string; amountRaw: bigint }): { to: string; data: string; value: string } {
  if (!HEX40.test(p.to)) throw new Error("Invalid recipient address.")
  if (p.amountRaw <= 0n) throw new Error("Amount must be more than zero.")
  if (isNativeToken(p.tokenAddress)) return { to: p.to, data: "0x", value: "0x" + p.amountRaw.toString(16) }
  const addr = p.to.toLowerCase().replace(/^0x/, "").padStart(64, "0")
  const amt = p.amountRaw.toString(16).padStart(64, "0")
  return { to: p.tokenAddress, data: TRANSFER_SELECTOR + addr + amt, value: "0x0" }
}

export type SendCheckInput = {
  from: string
  to: string
  tokenAddress: string
  tokenSymbol: string
  amountRaw: bigint
  balanceRaw: bigint
  ethBalanceRaw: bigint
  reserveWei: bigint
  /** eth_getCode result is non-empty; null when unknown. */
  recipientIsContract: boolean | null
  /** Set when the recipient is a smart wallet (Coinbase Smart Wallet, Safe, EIP-7702…): calm note, no tick. */
  recipientSmartWallet?: string | null
}

export type SendCheck = {
  /** Problems that stop the send. */
  errors: string[]
  /** Risks the user must read and tick before sending. */
  warnings: string[]
  /** Calm notes, no tick needed. */
  notes: string[]
  /** Reassuring gold notes (e.g. smart wallet recipients), no tick needed. */
  info: string[]
  needsAck: boolean
}

export function checkSend(i: SendCheckInput): SendCheck {
  const errors: string[] = []
  const warnings: string[] = []
  const notes: string[] = []
  const info: string[] = []
  const to = i.to.toLowerCase()
  const native = isNativeToken(i.tokenAddress)
  if (!HEX40.test(i.to)) errors.push("The recipient is not a valid address.")
  if (to === ZERO_ADDRESS) errors.push("That is the zero address. Anything sent there is gone for good.")
  if (i.amountRaw <= 0n) errors.push("Enter an amount above zero.")
  if (i.amountRaw > i.balanceRaw) errors.push(`You don't have that much ${i.tokenSymbol}.`)
  const ethNeeded = native ? i.amountRaw + i.reserveWei : i.reserveWei
  if (!errors.length && i.ethBalanceRaw < ethNeeded) {
    errors.push(native ? "Leave a little ETH for the network fee: try Max, or a smaller amount." : "You need a little ETH on Base to pay the network fee.")
  }
  if (to === i.from.toLowerCase()) notes.push("This is your own address: you would be sending to yourself.")
  if (!native && to === i.tokenAddress.toLowerCase()) {
    warnings.push(`This is the ${i.tokenSymbol} token contract itself. Tokens sent to their own contract are almost always lost.`)
  } else if (to === DEAD_ADDRESS) {
    warnings.push("This is a burn address. Anything sent there can never be recovered.")
  } else if (i.recipientSmartWallet) {
    info.push(
      /7702/.test(i.recipientSmartWallet)
        ? "This is a normal wallet upgraded with smart-wallet features (EIP-7702). Sends to it work like a normal wallet."
        : `This is a smart wallet (${i.recipientSmartWallet}). Sends to it work like a normal wallet.`,
    )
  } else if (i.recipientIsContract) {
    warnings.push("This address is a smart contract, not a personal wallet. Only send if you know it can receive this token (some exchanges and smart wallets can; many contracts cannot).")
  }
  if (i.recipientIsContract === null && !i.recipientSmartWallet) notes.push("Couldn't check whether this address is a contract.")
  notes.push("Sends on Base can't be reversed. Double-check the address.")
  return { errors, warnings, notes, info, needsAck: warnings.length > 0 }
}

/** Short form for display: 0x1234…abcd. */
export function shortAddr(a: string): string {
  return a && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a
}
