"use client"

import { useEffect, useMemo, useState } from "react"
import { getAddress } from "viem"

const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
const WETH = "0x4200000000000000000000000000000000000006"

/** Local art for the TobyWorld trio, $bushid0toadz7 (and ETH), keyed by contract so a symbol clash can never pick it up. */
export const TOKEN_LOGO_OVERRIDES: Record<string, string> = {
  "0xb8d98a102b0079b69ffbc760c8d857a31653e56e": "/tokens/toby.png",
  "0x3a1a33cf4553db61f0db2c1e1721cd480b02789f": "/tokens/taboshi-leaf.png",
  "0x6d96f18f00b815b2109a3766e79f6a7ad7785624": "/tokens/patience-triangle.png",
  // Current coin art from its onchain Zora metadata (contractURI image), saved locally.
  "0x28736234cb2d7b305ce07157f6bc07daca08f3b7": "/tokens/bushid0toadz7.png",
  [NATIVE]: "https://assets.coingecko.com/coins/images/279/small/ethereum.png",
}

/**
 * Ordered image candidates for a Base token, all keyed by its address:
 * local override → token-list/onchain logo given by the API → Trust Wallet (Coinbase-listed Base assets) → DexScreener.
 */
export function tokenLogoCandidates(address: string | null | undefined, given?: string | null): string[] {
  const a = (address ?? "").toLowerCase()
  const override = TOKEN_LOGO_OVERRIDES[a]
  if (override) return [override]
  const out: string[] = []
  if (given) out.push(given)
  if (/^0x[0-9a-f]{40}$/.test(a) && a !== NATIVE) {
    try {
      out.push(`https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/base/assets/${getAddress(a)}/logo.png`)
    } catch {
      /* bad checksum input: skip */
    }
    out.push(`https://dd.dexscreener.com/ds-data/tokens/base/${a}.png`)
  }
  if (a === WETH && !given) out.unshift("https://assets.coingecko.com/coins/images/2518/small/weth.png")
  return [...new Set(out)]
}

/** Token image with address-keyed fallbacks and a monogram placeholder; never borrows another token's art. */
export function TokenLogo({
  address,
  logo,
  symbol,
  size = 24,
  className = "",
}: {
  address: string | null | undefined
  logo?: string | null
  symbol: string
  size?: number
  className?: string
}) {
  const candidates = useMemo(() => tokenLogoCandidates(address, logo), [address, logo])
  const [i, setI] = useState(0)
  useEffect(() => setI(0), [candidates])
  const src = candidates[i]
  const style = { width: size, height: size }
  if (!src)
    return (
      <span
        style={{ ...style, fontSize: Math.max(8, size * 0.38) }}
        className={`flex shrink-0 items-center justify-center rounded-full bg-[linear-gradient(140deg,#0b2d57,#001F3F)] font-semibold text-[#fff1b8] ring-1 ring-[#e0b23a]/40 ${className}`}
        aria-hidden
      >
        {symbol.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?"}
      </span>
    )
  return (
    // eslint-disable-next-line @next/next/no-img-element -- remote token art from many hosts
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      style={style}
      loading="lazy"
      onError={() => setI((n) => n + 1)}
      className={`shrink-0 rounded-full bg-[#001F3F] object-cover ${className}`}
    />
  )
}
