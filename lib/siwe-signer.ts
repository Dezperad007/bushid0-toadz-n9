import { createSIWEMessage, formatSIWEMessage, type SIWEMessage } from "./siwe-core"

/** Signs a fresh SIWE message with an EIP-1193 provider (personal_sign). */
export async function signSIWE(
  provider: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  address: string,
  chainId: number = 8453,
): Promise<{ siweMessage: SIWEMessage; siweSignature: string }> {
  const { getAddress, toHex } = await import("viem")
  // Sign as the account the wallet actually exposes (Coinbase Wallet rejects or
  // mis-routes personal_sign for an address it does not control).
  let signer = address
  try {
    const accounts = (await provider.request({ method: "eth_accounts" })) as string[] | undefined
    const match = accounts?.find((a) => a.toLowerCase() === address.toLowerCase())
    if (accounts?.length && !match) {
      throw new Error("Your wallet is connected to a different account. Switch to " + address.slice(0, 6) + "… and try again.")
    }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Your wallet")) throw e
  }
  try {
    signer = getAddress(address)
  } catch {
    /* keep as given */
  }
  const nonceRes = await fetch("/api/auth/siwe/nonce", { credentials: "include" })
  const { nonce } = await nonceRes.json()
  const siweMessage = createSIWEMessage(signer, chainId, nonce)
  // Hex-encode: Coinbase Wallet's in-app browser and some mobile wallets mis-handle raw
  // UTF-8 strings containing newlines in personal_sign; hex is the spec form.
  const siweSignature = (await provider.request({
    method: "personal_sign",
    params: [toHex(formatSIWEMessage(siweMessage)), signer],
  })) as string
  return { siweMessage, siweSignature }
}
