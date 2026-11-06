import type { Eip1193Provider } from "@/lib/wallet-providers"


export type PrivySigner = (message: string) => Promise<string>
export type PrivyProviderGeneration = { address: string; kind: "privy-generation" }
type ActivePrivyWallet = { address: string; provider: Eip1193Provider; sign: PrivySigner; generation: PrivyProviderGeneration }
let active: ActivePrivyWallet | null = null

export function registerPrivyProvider(
  provider: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> } | null,
  address?: string,
  sign?: PrivySigner,
): void {
  if (!provider || !address || !sign) { active = null; return }
  const generation: PrivyProviderGeneration = { address: address.toLowerCase(), kind: "privy-generation" }
  active = {
        address: address.toLowerCase(),
        generation,
        // EIP-1193 providers with listeners keep their prototype; public
        // convenience APIs (connect/disconnect/switchChain) are preserved as own
        // enumerable properties through Object.assign, as in the original rail.
        provider: Object.assign(Object.create(Object.getPrototypeOf(provider)), provider, {
          request: (args: { method: string; params?: unknown[] | object }) => provider.request({
            method: args.method,
            // Bushido's transaction/signing methods use standard array params.
            params: Array.isArray(args.params) ? args.params : undefined,
          }),
        }),
        sign,
      }
}

export function hasPrivyProviderGeneration(address: string): PrivyProviderGeneration | null {
  return active?.address === address.toLowerCase() ? active.generation : null
}
export const getPrivyProvider = (): Eip1193Provider | null => active?.provider ?? null
export const getPrivyAddress = (): string | null => active?.address ?? null
export const getPrivySigner = (): PrivySigner | null => active?.sign ?? null
