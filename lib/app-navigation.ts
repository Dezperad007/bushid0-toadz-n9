/** In-app paths that should keep the live wallet / Farcaster session mounted. */
export const APP_NAV_PATHS = ["/", "/game", "/leaderboard", "/vault", "/privacy", "/terms"] as const

export type AppIdentity = {
  fid?: number | string | null
  wallet?: string | null
}

/** Build a same-origin href, keeping fid/wallet query params as a hard-reload fallback. */
export function appHref(path: string, identity: AppIdentity = {}): string {
  const [pathname, existing] = path.split("?")
  const params = new URLSearchParams(existing || "")
  if (identity.fid) params.set("fid", String(identity.fid))
  if (identity.wallet) params.set("wallet", identity.wallet)
  const qs = params.toString()
  return qs ? `${pathname}?${qs}` : pathname
}

export function isAppNavPath(path: string): boolean {
  const pathname = path.split("?")[0]
  return (APP_NAV_PATHS as readonly string[]).includes(pathname)
}
