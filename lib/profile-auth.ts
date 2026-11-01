import { authFetch, clearWalletSessionToken, walletFetch } from "@/lib/auth-fetch"
import { ensureWalletSession } from "@/lib/siwe-message"
import { getSigningProvider } from "@/lib/wallet-tx"

type Sdk = Parameters<typeof authFetch>[0]

/**
 * authFetch for profile writes. Wallet-only users (installed PWA, Coinbase Wallet
 * browser) often have no wallet session yet, so the first save returned 401
 * "Authentication required". On 401 we ask the wallet to sign in once and retry.
 */
export async function profileFetch(sdk: Sdk, url: string, init: RequestInit, address?: string | null): Promise<Response> {
  const res = await authFetch(sdk, url, init)
  if (res.status !== 401 || !address) return res
  const provider = await getSigningProvider(sdk as any)
  if (!provider) return res
  clearWalletSessionToken()
  await Promise.race([
    ensureWalletSession(provider as any, address),
    new Promise((_, rej) => setTimeout(() => rej(new Error("Wallet sign-in timed out")), 90_000)),
  ])
  return walletFetch(url, init)
}
