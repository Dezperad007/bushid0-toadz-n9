import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { join } from "node:path"
import {
  PINNED_LOGOS,
  LOGO_SOURCES,
  LOGO_HIT_TTL_MS,
  LOGO_MISS_TTL_MS,
  NATIVE_ETH_ADDRESS,
  pinnedLogo,
  publicLogoUrl,
  rewriteIpfs,
  parseMetadataImage,
  isAllowedLogoHost,
  isSafeLogoUrl,
  hostIsBlocked,
  logoCacheGet,
  logoCacheSet,
  logoCacheClear,
  letterFallback,
} from "../lib/token-logos.ts"

const root = fileURLToPath(new URL("..", import.meta.url))
const read = (p) => readFileSync(join(root, p), "utf8")

const TOBY = "0xb8D98a102b0079B69FFbc760C8d857A31653e56e"
const TABOSHI = "0x3a1A33cf4553Db61F0DB2C1e1721cD480B02789f"
const PATIENCE = "0x6D96f18F00B815B2109A3766E79F6A7aD7785624"
const BUSHIDO = "0x28736234cb2d7b305ce07157f6bc07daca08f3b7"
const DOCT = "0xB8A768c457D2B7dd2622B055294dFe32e81fB0df"
const RANDOM = "0x1111111111111111111111111111111111111111"

test("pinned lore map is address-keyed and points at local art that exists", () => {
  assert.equal(pinnedLogo(TOBY), "/tokens/toby.png")
  assert.equal(pinnedLogo(TABOSHI), "/tokens/taboshi-leaf.png")
  assert.equal(pinnedLogo(PATIENCE), "/tokens/patience-triangle.png")
  assert.equal(pinnedLogo(BUSHIDO), "/tokens/bushid0toadz7.png")
  assert.equal(pinnedLogo(TOBY.toLowerCase()), "/tokens/toby.png")
  assert.equal(pinnedLogo(DOCT), null, "DOCT is not a lore pin; it must go through the generic chain")
  assert.equal(pinnedLogo(RANDOM), null)
  for (const src of Object.values(PINNED_LOGOS)) {
    if (src.startsWith("/tokens/")) assert.ok(existsSync(join(root, "public", src.replace(/^\//, ""))), src)
  }
})

test("publicLogoUrl uses pinned local files, otherwise the same-origin resolver", () => {
  assert.equal(publicLogoUrl(BUSHIDO), "/tokens/bushid0toadz7.png")
  assert.equal(publicLogoUrl(RANDOM), `/api/wallet/logo?address=${RANDOM.toLowerCase()}`)
  assert.match(publicLogoUrl(NATIVE_ETH_ADDRESS), /\/api\/wallet\/logo\?address=0xeeee/)
})

test("ipfs:// and bare CIDs rewrite through the Pinata gateway", () => {
  const cid = "bafkreienxhk2t4635wvu4z4c3fwitobkmc5diatydvbpatxrnpksv6qucy"
  assert.equal(rewriteIpfs(`ipfs://${cid}`), `https://gateway.pinata.cloud/ipfs/${cid}`)
  assert.equal(rewriteIpfs(`ipfs://ipfs/${cid}`), `https://gateway.pinata.cloud/ipfs/${cid}`)
  assert.equal(rewriteIpfs(cid), `https://gateway.pinata.cloud/ipfs/${cid}`)
  assert.equal(rewriteIpfs("https://example.com/logo.png"), "https://example.com/logo.png")
  assert.equal(rewriteIpfs(""), null)
  assert.equal(rewriteIpfs("  "), null)
})

test("parseMetadataImage reads Zora-style image and content.uri fields", () => {
  assert.equal(parseMetadataImage({ image: "ipfs://abc" }), "ipfs://abc")
  assert.equal(
    parseMetadataImage({ name: "bushidotoadz7", content: { mime: "image/jpeg", uri: "ipfs://bafkreiimg" } }),
    "ipfs://bafkreiimg",
  )
  assert.equal(parseMetadataImage({ logoURI: "https://x/y.png" }), "https://x/y.png")
  assert.equal(parseMetadataImage({ image: { src: "https://x/z.png" } }), "https://x/z.png")
  assert.equal(parseMetadataImage(null), null)
  assert.equal(parseMetadataImage({}), null)
})

test("fallback source order is pinned, then Alchemy, Zora, Gecko, Dex, Trust, 1inch, Coinbase", () => {
  assert.deepEqual([...LOGO_SOURCES], [
    "pinned",
    "alchemy",
    "zora",
    "geckoterminal",
    "dexscreener",
    "trustwallet",
    "1inch",
    "coinbase",
  ])
  const resolve = read("lib/token-logo-resolve.ts")
  const start = resolve.indexOf("const steps")
  const block = resolve.slice(start, resolve.indexOf("for (const [source, fn]", start))
  const order = [...block.matchAll(/\["(alchemy|zora|geckoterminal|dexscreener|trustwallet|1inch|coinbase)"/g)].map((m) => m[1])
  assert.deepEqual(order, ["alchemy", "zora", "geckoterminal", "dexscreener", "trustwallet", "1inch", "coinbase"])
})

test("logo URL allowlist blocks private hosts, keyed Alchemy RPC, and query API keys", () => {
  assert.equal(hostIsBlocked("127.0.0.1"), true)
  assert.equal(hostIsBlocked("localhost"), true)
  assert.equal(hostIsBlocked("169.254.169.254"), true)
  assert.equal(hostIsBlocked("10.0.0.5"), true)
  assert.equal(hostIsBlocked("192.168.1.9"), true)
  assert.equal(hostIsBlocked("172.16.0.1"), true)
  assert.equal(isAllowedLogoHost("gateway.pinata.cloud"), true)
  assert.equal(isAllowedLogoHost("assets.geckoterminal.com"), true)
  assert.equal(isAllowedLogoHost("evil.example"), false)
  assert.equal(isSafeLogoUrl("https://gateway.pinata.cloud/ipfs/abc"), true)
  assert.equal(isSafeLogoUrl("https://127.0.0.1/x.png"), false)
  assert.equal(isSafeLogoUrl("https://base-mainnet.g.alchemy.com/v2/sekret"), false)
  assert.equal(isSafeLogoUrl("https://assets.coingecko.com/coins/images/279/small/ethereum.png?apikey=sekret"), false)
})

test("cache stores hits and misses with a short miss TTL", () => {
  logoCacheClear()
  const t0 = 1_000_000
  logoCacheSet(RANDOM, { source: "dexscreener", url: "https://dd.dexscreener.com/x.png" }, t0)
  assert.equal(logoCacheGet(RANDOM, t0 + 1000)?.source, "dexscreener")
  assert.equal(logoCacheGet(RANDOM, t0 + LOGO_HIT_TTL_MS + 1), null)
  logoCacheSet(DOCT, { source: "miss", url: null }, t0)
  assert.equal(logoCacheGet(DOCT, t0 + 60_000)?.source, "miss")
  assert.equal(logoCacheGet(DOCT, t0 + LOGO_MISS_TTL_MS + 1), null)
  assert.ok(LOGO_MISS_TTL_MS < LOGO_HIT_TTL_MS)
  logoCacheClear()
})

test("gold-on-navy letter fallback and img onError are wired in the wallet list", () => {
  assert.equal(letterFallback("BUSHID0TOADZ7"), "BU")
  assert.equal(letterFallback("DOCT"), "DO")
  assert.equal(letterFallback("ETH", true), "Ξ")
  const home = read("components/wallet/wallet-home.tsx")
  assert.match(home, /<TokenLogo /)
  assert.doesNotMatch(home, /ELEMENT_EMOJI/)
  const logo = read("components/token-logo.tsx")
  assert.match(logo, /onError=\{\(\) => \{\s*setLoaded\(false\)/)
  assert.match(logo, /onLoad=\{\(\) => setLoaded\(true\)\}/)
  assert.match(logo, /loaded \? "opacity-100" : "opacity-0"/)
  assert.match(logo, /text-\[#e0b23a\]/)
  assert.match(logo, /bg-\[#001F3F\]/)
})

test("resolver and logo route never log secrets; CSP img-src is unchanged", () => {
  const resolve = read("lib/token-logo-resolve.ts")
  const route = read("app/api/wallet/logo/route.ts")
  for (const src of [resolve, route]) {
    assert.doesNotMatch(src, /console\.(log|info|debug|warn)\(/)
    assert.doesNotMatch(src, /\$\{process\.env\.ALCHEMY_API_KEY\}/)
  }
  assert.match(resolve, /process\.env\.ALCHEMY_API_KEY/)
  const cfg = read("next.config.mjs")
  assert.match(cfg, /img-src 'self' data: blob: https:/)
  assert.doesNotMatch(cfg, /img-src[^"]*\*/)
})

test("tokens API always points at the generic logo pipeline", () => {
  const tokens = read("app/api/wallet/tokens/route.ts")
  assert.match(tokens, /logo: publicLogoUrl\(t\.address\)/)
  assert.match(tokens, /logo: publicLogoUrl\(NATIVE_ETH\)/)
})
