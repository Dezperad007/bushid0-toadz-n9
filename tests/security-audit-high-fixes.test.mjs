import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import {
  IMAGE_PROXY_SECURITY_HEADERS,
  fetchSafeWithRedirects,
  isSafeGatewayRedirectUrl,
  readResponseBytesLimited,
  sniffRasterImageType,
} from "../lib/image-proxy-safety.ts"
import { isSafeLogoUrl } from "../lib/token-logos.ts"
import {
  BASE_CHAIN_ID,
  MIN_FEE_WEI,
  USER_OP_EVENT_TOPIC,
  extractUserOpSenders,
  findVerifiedAlchemyTransfer,
  findVerifiedTracePayment,
  isExpectedBaseChain,
  isFeeTxFresh,
  normalizeTxHash,
  verifyDirectFeePayment,
  verifyFeePayer,
} from "../lib/claim-fee-verify.ts"
import {
  signGameSessionToken,
  verifyGameSessionToken,
} from "../lib/game-session-token.ts"
import { validateRunPlausibility } from "../lib/game-play-policy.ts"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

// ============================================================================
// H-1: Same-origin SVG XSS & M-2: Redirect SSRF
// ============================================================================

test("H-1: sniffRasterImageType accepts valid raster magic bytes and rejects SVG/HTML/XML", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
  const gif = new TextEncoder().encode("GIF89a\x01\x00")
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])
  const avif = new Uint8Array([0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66])

  assert.equal(sniffRasterImageType(png), "image/png")
  assert.equal(sniffRasterImageType(jpeg), "image/jpeg")
  assert.equal(sniffRasterImageType(gif), "image/gif")
  assert.equal(sniffRasterImageType(webp), "image/webp")
  assert.equal(sniffRasterImageType(avif), "image/avif")

  // Attack payloads: SVG XSS, XML-prefixed SVG, HTML
  const svgXss = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(sessionStorage.getItem(\'bt_wallet_session\'))"></svg>')
  const xmlSvg = new TextEncoder().encode('<?xml version="1.0"?><svg><script>fetch("https://evil.test")</script></svg>')
  const html = new TextEncoder().encode("<!DOCTYPE html><script>alert(1)</script>")

  assert.equal(sniffRasterImageType(svgXss), null)
  assert.equal(sniffRasterImageType(xmlSvg), null)
  assert.equal(sniffRasterImageType(html), null)
  assert.equal(sniffRasterImageType(new Uint8Array()), null)
})

test("M-2: fetchSafeWithRedirects re-validates every hop and blocks SSRF to private IPs / disallowed hosts", async () => {
  // 1. Legitimate 1-hop redirect between allowed hosts succeeds
  const okFetch = async (url) => {
    if (url === "https://gateway.pinata.cloud/ipfs/QmTest") {
      return new Response(null, {
        status: 302,
        headers: { location: "https://assets.coingecko.com/coins/images/279/small/ethereum.png" },
      })
    }
    return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), { status: 200 })
  }
  const okRes = await fetchSafeWithRedirects("https://gateway.pinata.cloud/ipfs/QmTest", {
    validateUrl: isSafeLogoUrl,
    maxHops: 2,
    fetchImpl: okFetch,
  })
  assert.equal(okRes.ok, true)
  assert.equal(okRes.hops, 1)

  // 2. Attack: allowed host 302-redirects to AWS/GCP metadata IP 169.254.169.254
  const ssrfMetadataFetch = async () =>
    new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } })
  const blocked1 = await fetchSafeWithRedirects("https://gateway.pinata.cloud/ipfs/QmEvil", {
    validateUrl: isSafeLogoUrl,
    maxHops: 2,
    fetchImpl: ssrfMetadataFetch,
  })
  assert.deepEqual(blocked1, { ok: false, reason: "unsafe_url" })

  // 3. Attack: allowed host 302-redirects to loopback 127.0.0.1
  const ssrfLocalFetch = async () =>
    new Response(null, { status: 302, headers: { location: "http://127.0.0.1:8080/internal" } })
  const blocked2 = await fetchSafeWithRedirects("https://gateway.pinata.cloud/ipfs/QmEvil2", {
    validateUrl: isSafeLogoUrl,
    maxHops: 2,
    fetchImpl: ssrfLocalFetch,
  })
  assert.deepEqual(blocked2, { ok: false, reason: "unsafe_url" })

  // 4. Attack: redirect loop exceeds maxHops
  const loopFetch = async () =>
    new Response(null, { status: 302, headers: { location: "https://gateway.pinata.cloud/ipfs/QmLoop" } })
  const blockedLoop = await fetchSafeWithRedirects("https://gateway.pinata.cloud/ipfs/QmLoop", {
    validateUrl: isSafeLogoUrl,
    maxHops: 2,
    fetchImpl: loopFetch,
  })
  assert.deepEqual(blockedLoop, { ok: false, reason: "too_many_redirects" })

  // 5. Gateway redirect validator blocks http and private IPs
  assert.equal(isSafeGatewayRedirectUrl("https://ipfs.io/ipfs/QmTest"), true)
  assert.equal(isSafeGatewayRedirectUrl("http://ipfs.io/ipfs/QmTest"), false)
  assert.equal(isSafeGatewayRedirectUrl("https://10.0.0.1/secret"), false)
  assert.equal(isSafeGatewayRedirectUrl("https://localhost/secret"), false)
})

test("H-1: readResponseBytesLimited enforces byte ceiling even without Content-Length", async () => {
  const big = new Uint8Array(2048).fill(0x41)
  const resp = new Response(big)
  assert.equal(await readResponseBytesLimited(resp, 1024), "too_large")
  const smallResp = new Response(new Uint8Array([1, 2, 3, 4]))
  const bytes = await readResponseBytesLimited(smallResp, 1024)
  assert.ok(bytes instanceof Uint8Array && bytes.length === 4)
})

test("H-1 & M-2: image proxy routes enforce sandbox CSP, nosniff, raster sniffing, and manual redirects", async () => {
  assert.equal(IMAGE_PROXY_SECURITY_HEADERS["Content-Security-Policy"], "default-src 'none'; sandbox")
  assert.equal(IMAGE_PROXY_SECURITY_HEADERS["X-Content-Type-Options"], "nosniff")

  const nftSrc = await read("app/api/nfts/image/route.ts")
  assert.match(nftSrc, /sniffRasterImageType/)
  assert.match(nftSrc, /IMAGE_PROXY_SECURITY_HEADERS/)
  assert.match(nftSrc, /fetchSafeWithRedirects/)
  assert.doesNotMatch(nftSrc, /redirect:s*["']follow["']/)

  const logoSrc = await read("app/api/wallet/logo/route.ts")
  assert.match(logoSrc, /sniffRasterImageType/)
  assert.match(logoSrc, /IMAGE_PROXY_SECURITY_HEADERS/)
  assert.match(logoSrc, /fetchSafeWithRedirects/)
  assert.doesNotMatch(logoSrc, /redirect:s*["']follow["']/)
})

// ============================================================================
// H-2: Claim Fee Bypass
// ============================================================================

const FEE_RECIPIENT = "0xaf3ef1251132c81deca221561b8e07c78fe4a146"
const PLAYER_WALLET = "0xf379bd56f226b26163f5d459018adbcde400c57e"
const OTHER_WALLET = "0x1111111111111111111111111111111111111111"
const TX_HASH = "0x78350d0df60bf5c55005e6041db7c69cce543c413275b734a595f467df0b1410"

test("H-2: direct EOA fee verification accepts valid payment and rejects 0-ETH calldata attack", () => {
  // Legitimate direct EOA payment
  const ok = verifyDirectFeePayment(
    { from: PLAYER_WALLET, to: FEE_RECIPIENT, value: "0x48c27395000" }, // 5e12 wei > MIN_FEE_WEI
    [FEE_RECIPIENT],
    MIN_FEE_WEI,
  )
  assert.ok(ok && ok.ok && ok.from === PLAYER_WALLET)

  // Attack: 0-ETH transaction with crafted execute() calldata to an attacker contract
  const spoofed = verifyDirectFeePayment(
    { from: PLAYER_WALLET, to: OTHER_WALLET, value: "0x0" },
    [FEE_RECIPIENT],
    MIN_FEE_WEI,
  )
  assert.equal(spoofed, null)

  // Underpayment rejected
  const underpaid = verifyDirectFeePayment(
    { from: PLAYER_WALLET, to: FEE_RECIPIENT, value: (MIN_FEE_WEI - 1n).toString() },
    [FEE_RECIPIENT],
    MIN_FEE_WEI,
  )
  assert.equal(underpaid, null)
})

test("H-2: smart-wallet trace & Alchemy transfer verification accepts real AA payments and rejects reverted calls", () => {
  // Legitimate callTracer tree (EntryPoint -> SmartWallet.execute -> FEE_RECIPIENT)
  const goodTrace = {
    from: "0x0000000000000000000000000000000000000001",
    to: "0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789",
    value: "0x0",
    calls: [
      {
        from: "0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789",
        to: PLAYER_WALLET,
        value: "0x0",
        calls: [
          {
            from: PLAYER_WALLET,
            to: FEE_RECIPIENT,
            value: "0x48c27395000",
          },
        ],
      },
    ],
  }
  const traceHit = findVerifiedTracePayment(goodTrace, [FEE_RECIPIENT], MIN_FEE_WEI)
  assert.ok(traceHit && traceHit.from === PLAYER_WALLET && traceHit.to === FEE_RECIPIENT)

  // Attack: inner call reverted
  const revertedInner = structuredClone(goodTrace)
  revertedInner.calls[0].calls[0].error = "execution reverted"
  assert.equal(findVerifiedTracePayment(revertedInner, [FEE_RECIPIENT], MIN_FEE_WEI), null)

  // Attack: parent call reverted (must ignore child value transfer!)
  const revertedParent = structuredClone(goodTrace)
  revertedParent.calls[0].error = "execution reverted"
  assert.equal(findVerifiedTracePayment(revertedParent, [FEE_RECIPIENT], MIN_FEE_WEI), null)

  // Legitimate block-scoped alchemy_getAssetTransfers match (Coinbase Smart Wallet)
  const alchemyHit = findVerifiedAlchemyTransfer(
    [
      {
        hash: TX_HASH,
        from: PLAYER_WALLET,
        to: FEE_RECIPIENT,
        value: 0.000005,
        category: "internal",
        rawContract: { value: "0x048c27395000" },
      },
    ],
    TX_HASH,
    [FEE_RECIPIENT],
    MIN_FEE_WEI,
  )
  assert.ok(alchemyHit && alchemyHit.from === PLAYER_WALLET && alchemyHit.valueWei === 5_000_000_000_000n)

  // Wrong tx hash rejected
  assert.equal(
    findVerifiedAlchemyTransfer(
      [{ hash: "0x" + "1".repeat(64), from: PLAYER_WALLET, to: FEE_RECIPIENT, rawContract: { value: "0x048c27395000" } }],
      TX_HASH,
      [FEE_RECIPIENT],
      MIN_FEE_WEI,
    ),
    null,
  )
})

test("H-2: payer, chainId, freshness, and hash normalization checks", () => {
  // Payer check: direct EOA
  assert.equal(
    verifyFeePayer({ claimingWallet: PLAYER_WALLET, isDirectPayment: true, txFrom: PLAYER_WALLET, txTo: FEE_RECIPIENT }),
    true,
  )
  assert.equal(
    verifyFeePayer({ claimingWallet: PLAYER_WALLET, isDirectPayment: true, txFrom: OTHER_WALLET, txTo: FEE_RECIPIENT }),
    false,
  )

  // Payer check: ERC-4337 EntryPoint UserOperationEvent sender
  const paddedPlayer = "0x000000000000000000000000" + PLAYER_WALLET.slice(2)
  const uoLogs = [{ topics: [USER_OP_EVENT_TOPIC, "0x" + "a".repeat(64), paddedPlayer] }]
  assert.deepEqual(extractUserOpSenders(uoLogs), [PLAYER_WALLET])
  assert.equal(
    verifyFeePayer({
      claimingWallet: PLAYER_WALLET,
      isDirectPayment: false,
      txFrom: OTHER_WALLET, // bundler EOA
      txTo: "0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789",
      receiptLogs: uoLogs,
    }),
    true,
  )
  assert.equal(
    verifyFeePayer({
      claimingWallet: OTHER_WALLET,
      isDirectPayment: false,
      txFrom: "0x2222222222222222222222222222222222222222",
      txTo: "0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789",
      receiptLogs: uoLogs,
    }),
    false,
  )

  // Chain check
  assert.equal(isExpectedBaseChain("0x2105"), true)
  assert.equal(isExpectedBaseChain(BASE_CHAIN_ID), true)
  assert.equal(isExpectedBaseChain("0x1"), false)

  // Freshness check
  const nowMs = Date.parse("2027-01-01T23:00:00Z")
  const tenMinsAgoHex = "0x" + Math.floor((nowMs - 10 * 60 * 1000) / 1000).toString(16)
  const threeHoursAgoHex = "0x" + Math.floor((nowMs - 3 * 60 * 60 * 1000) / 1000).toString(16)
  assert.equal(isFeeTxFresh(tenMinsAgoHex, nowMs), true)
  assert.equal(isFeeTxFresh(threeHoursAgoHex, nowMs), false)

  // Hash normalization
  assert.equal(normalizeTxHash(TX_HASH.toUpperCase()), TX_HASH)
  assert.equal(normalizeTxHash("not-a-hash"), null)
})

test("H-2: /api/auth/claim no longer contains calldata-only fee bypass", async () => {
  const claimSrc = await read("app/api/auth/claim/route.ts")
  assert.doesNotMatch(claimSrc, /function checkCalldata/)
  assert.doesNotMatch(claimSrc, /checkCalldata\(\)/)
  assert.doesNotMatch(claimSrc, /inputLc\.includes\(recipientWord\)/)
  assert.match(claimSrc, /verifyDirectFeePayment/)
  assert.match(claimSrc, /findVerifiedAlchemyTransfer/)
  assert.match(claimSrc, /findVerifiedTracePayment/)
  assert.match(claimSrc, /isFeeTxFresh/)
  assert.match(claimSrc, /verifyFeePayer/)
})

// ============================================================================
// H-3: Tournament & Points Farming
// ============================================================================

test("H-3: signed game session tokens verify valid sessions and reject tampering/replays/wrong FID", () => {
  const secret = "test-game-session-secret-0123456789"
  const token = signGameSessionToken(
    { sessionId: "sess-123", fid: 901823, wallet: PLAYER_WALLET, startedAtMs: 1_798_800_000_000 },
    secret,
  )

  const ok = verifyGameSessionToken(token, { fid: 901823, wallet: PLAYER_WALLET.toUpperCase() }, secret)
  assert.equal(ok.ok, true)
  assert.equal(ok.payload.sessionId, "sess-123")

  // Wrong FID rejected
  assert.deepEqual(verifyGameSessionToken(token, { fid: 12345, wallet: PLAYER_WALLET }, secret), {
    ok: false,
    reason: "fid_mismatch",
  })

  // Wrong wallet rejected
  assert.deepEqual(verifyGameSessionToken(token, { fid: 901823, wallet: OTHER_WALLET }, secret), {
    ok: false,
    reason: "wallet_mismatch",
  })

  // Tampered payload rejected
  const [payloadPart, sigPart] = token.split(".")
  const tampered = payloadPart.slice(0, -1) + (payloadPart.endsWith("A") ? "B" : "A") + "." + sigPart
  assert.deepEqual(verifyGameSessionToken(tampered, { fid: 901823, wallet: PLAYER_WALLET }, secret), {
    ok: false,
    reason: "bad_signature",
  })

  // Missing token rejected
  assert.deepEqual(verifyGameSessionToken(null, { fid: 901823 }, secret), {
    ok: false,
    reason: "missing",
  })
})

test("H-3: Super Toby plausibility checks allow real runs and block audit PoC + Dec 29 farmed runs", () => {
  // Real production runs (all pass with generous headroom)
  assert.equal(validateRunPlausibility({ score: 14_546, treasures: 60 }, 71).ok, true)
  assert.equal(validateRunPlausibility({ score: 22_557, treasures: 91 }, 89).ok, true)
  assert.equal(validateRunPlausibility({ score: 50_097, treasures: 214 }, 179).ok, true)
  assert.equal(validateRunPlausibility({ score: 154_352, treasures: 200 }, 300).ok, true)

  // Audit PoC: wait 15s, POST { score: 40000, treasures: 100 }
  assert.equal(validateRunPlausibility({ score: 40_000, treasures: 100 }, 15).ok, false)

  // Dec 29 farmed runs: 100k–250k in 17s
  assert.equal(validateRunPlausibility({ score: 100_000, treasures: 0 }, 17).ok, false)
  assert.equal(validateRunPlausibility({ score: 250_000, treasures: 0 }, 17).ok, false)

  // Treasure-only burst: 100 treasures in 15s
  assert.equal(validateRunPlausibility({ score: 1_000, treasures: 100 }, 15).ok, false)
})

test("H-3: /api/game-stats and /api/share-claim enforce server-side anti-cheat and claim ownership", async () => {
  const gsSrc = await read("app/api/game-stats/route.ts")
  assert.match(gsSrc, /signGameSessionToken/)
  assert.match(gsSrc, /verifyGameSessionToken/)
  assert.match(gsSrc, /validateRunPlausibility/)
  assert.match(gsSrc, /minCooldownBetweenRunsSeconds/)
  assert.match(gsSrc, /game-stats:.*:fid:/)
  assert.match(gsSrc, /game-stats:.*:wallet:/)

  const scSrc = await read("app/api/share-claim/route.ts")
  assert.match(scSrc, /normalizeTxHash/)
  assert.match(scSrc, /from\("token_claims"\)/)
  assert.match(scSrc, /\.eq\("fid",\s*userFid\)/)
  assert.match(scSrc, /from\("claim_shares"\)/)
  assert.match(scSrc, /award_share_points/)
})
