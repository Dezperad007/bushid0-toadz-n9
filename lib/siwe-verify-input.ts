import { formatSIWEMessage, type SIWEMessage } from "@/lib/siwe-message"
import { isEthAddressInput } from "@/lib/address-input"

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/** Parse only the exact text produced by this app, so no signed bytes are lost. */
function parseSignedMessage(text: string): SIWEMessage | null {
  const lines = text.split("\n")
  let expirationTime: string | undefined
  if (lines[lines.length - 1]?.startsWith("Expiration Time: ")) {
    expirationTime = lines.pop()!.slice("Expiration Time: ".length)
  }
  if (lines.length < 10) return null
  const tail = lines.splice(lines.length - 5)
  const marker = " wants you to sign in with your Ethereum account:"
  const message: SIWEMessage = {
    domain: lines[0].slice(0, Math.max(0, lines[0].indexOf(marker))),
    address: lines[1],
    statement: lines.slice(3, -1).join("\n"),
    uri: tail[0].slice("URI: ".length),
    version: tail[1].slice("Version: ".length),
    chainId: Number(tail[2].slice("Chain ID: ".length)),
    nonce: tail[3].slice("Nonce: ".length),
    issuedAt: tail[4].slice("Issued At: ".length),
  }
  if (expirationTime) message.expirationTime = expirationTime
  return formatSIWEMessage(message) === text ? message : null
}

type Result =
  | { ok: true; message: SIWEMessage; signature: string }
  | { ok: false; error: string }

const fail = (error: string): Result => ({ ok: false, error })
const nonempty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0

export function parseSIWEVerifyInput(body: unknown): Result {
  if (!isJsonObject(body)) return fail("Invalid request body: expected a JSON object with message and signature")

  let message = body.message
  let signature = body.signature
  if (body.siweMessage !== undefined || body.siweSignature !== undefined) {
    if (body.message !== undefined || body.signature !== undefined) {
      return fail("Ambiguous sign-in request: send either message and signature, or siweMessage and siweSignature")
    }
    message = body.siweMessage
    signature = body.siweSignature
  }

  if (!message || !signature) return fail("Missing message or signature")
  if (typeof signature !== "string") return fail("Signature must be a hexadecimal string")

  if (typeof message === "string") {
    message = parseSignedMessage(message)
    if (!message) return fail("Invalid sign-in message. Reconnect your wallet and request a new signature")
  }
  if (!isJsonObject(message)) {
    return fail("Invalid sign-in message: expected a message object. Reconnect your wallet and try again")
  }
  if (message.address === undefined || message.address === null || message.address === "") {
    return fail("Missing wallet address in sign-in message. Reconnect your wallet and request a new signature")
  }
  if (!isEthAddressInput(message.address)) {
    return fail("Invalid wallet address: expected 0x followed by 40 hexadecimal characters")
  }
  for (const field of ["domain", "uri", "version", "nonce", "issuedAt"] as const) {
    if (!nonempty(message[field])) {
      return fail("Missing or invalid sign-in message field: " + field + ". Reconnect your wallet and request a new signature")
    }
  }
  if (typeof message.statement !== "string") {
    return fail("Invalid sign-in message: statement must be text")
  }
  if ((message.nonce as string).length < 8) {
    return fail("Invalid nonce. Reconnect your wallet and request a new signature")
  }
  if (typeof message.chainId !== "number" || !Number.isInteger(message.chainId)) {
    return fail("Invalid sign-in message: chainId must be a number")
  }
  if (!Number.isFinite(new Date(message.issuedAt as string).getTime())) {
    return fail("Invalid sign-in message: issuedAt must be a valid date")
  }
  const exp = message.expirationTime
  if (exp !== undefined && exp !== null && exp !== "") {
    if (typeof exp !== "string" || !Number.isFinite(new Date(exp).getTime())) {
      return fail("Invalid sign-in message: expirationTime must be a valid date")
    }
  }

  // Preserve the original signed fields, including the address checksum.
  const parsed = { ...message } as unknown as SIWEMessage
  if (exp === null) delete parsed.expirationTime

  // Match the app's wallet clients, which add 0x to otherwise unprefixed hex signatures.
  const normalizedSignature = /^(?:[0-9a-fA-F]{2})+$/.test(signature) ? "0x" + signature : signature
  return { ok: true, message: parsed, signature: normalizedSignature }
}
