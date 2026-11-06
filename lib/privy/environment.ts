export type WalletEnvironment = "mini-app" | "browser-or-wallet-browser" | "server"

/** Privy is opted out of both Farcaster and Base mini-app hosts at the provider. */
export function privyAvailable(appId: string, environment: WalletEnvironment): boolean {
  return appId.trim().length > 0 && environment === "browser-or-wallet-browser"
}

export function coinbaseInjectedHost(windowLike: any, navigatorLike: any): boolean {
  const eth = windowLike?.ethereum
  const ua = String(navigatorLike?.userAgent ?? "")
  return !!(eth?.isCoinbaseBrowser || /CoinbaseWallet/i.test(ua) ||
    (/android|iphone|ipad|ipod/i.test(ua) && eth?.isCoinbaseWallet))
}
