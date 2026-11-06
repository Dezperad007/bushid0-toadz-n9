import type { Eip1193Provider } from "@/lib/wallet-providers"


export type PrivySigner = (message: string) => Promise<string>
type ActivePrivyWallet = { address: string; provider: Eip1193Provider; sign: PrivySigner; sessionGeneration: number }
let sessionGeneration = 0
let active: ActivePrivyWallet | null = null

export function registerPrivyProvider(
  provider: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> } | null,
  address?: string,
  sign?: PrivySigner,
): void {
  sessionGeneration += 1
  active = provider && address && sign
    ? {
        address: address.toLowerCase(),
        provider: Object.assign(Object.create(Object.getPrototypeOf(provider)), provider, {
          request: (args: { method: string; params?: unknown[] | object }) => provider.request({
            method: args.method,
            // Bushido's transaction/signing methods use standard array params.
            params: Array.isArray(args.params) ? args.params : undefined,
          }),
        }),
        sign,
        sessionGeneration,
      }
    : null
}
export const getPrivyProvider = (): Eip1193Provider | null => active?.provider ?? null
export const getPrivyAddress = (): string | null => active?.address ?? null
export const getPrivySigner = (): PrivySigner | null => active?.sign ?? null
