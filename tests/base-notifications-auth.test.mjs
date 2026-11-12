import assert from "node:assert/strict"
import test from "node:test"
import { generateKeyPairSync, verify } from "node:crypto"
import { createCdpJwt, notificationsAuthHeaders, notificationsAuthMode } from "../lib/base-notifications-auth.ts"

const parts = (jwt) => { const [h, p, s] = jwt.split("."); return { h: JSON.parse(Buffer.from(h, "base64url")), p: JSON.parse(Buffer.from(p, "base64url")), s: Buffer.from(s, "base64url"), input: `${h}.${p}` } }

test("Ed25519 CDP secret (base64 seed+pub) signs a verifiable EdDSA JWT with CDP claims", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  const jwk = privateKey.export({ format: "jwk" })
  const seed = Buffer.from(jwk.d, "base64url"), pub = Buffer.from(jwk.x, "base64url")
  const secret = Buffer.concat([seed, pub]).toString("base64")
  const now = 1_800_000_000_000
  const jwt = createCdpJwt({ keyId: "key-123", keySecret: secret, method: "get", path: "/api/v1/notifications/app/users", now })
  const { h, p, s, input } = parts(jwt)
  assert.equal(h.alg, "EdDSA"); assert.equal(h.kid, "key-123"); assert.equal(h.typ, "JWT"); assert.match(h.nonce, /^[0-9a-f]{32}$/)
  assert.deepEqual(p, { sub: "key-123", iss: "cdp", nbf: 1_800_000_000, exp: 1_800_000_120, uris: ["GET dashboard.base.org/api/v1/notifications/app/users"] })
  assert.equal(verify(null, Buffer.from(input), publicKey, s), true)
})

test("ES256 PEM secret signs a verifiable ES256 JWT", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString().replace(/\n/g, "\\n")
  const jwt = createCdpJwt({ keyId: "k", keySecret: pem, method: "POST", path: "/api/v1/notifications/send" })
  const { h, s, input } = parts(jwt)
  assert.equal(h.alg, "ES256")
  assert.equal(verify("sha256", Buffer.from(input), { key: publicKey, dsaEncoding: "ieee-p1363" }, s), true)
})

test("auth mode and headers follow the environment; nothing configured throws", () => {
  assert.equal(notificationsAuthMode({}), "none")
  assert.throws(() => notificationsAuthHeaders("GET", "/x", {}))
  assert.equal(notificationsAuthMode({ BASE_NOTIFICATIONS_API_KEY: "k" }), "api-key")
  assert.deepEqual(notificationsAuthHeaders("GET", "/x", { BASE_NOTIFICATIONS_API_KEY: "k" }), { "x-api-key": "k" })
  assert.equal(notificationsAuthMode({ BASE_NOTIFICATIONS_BEARER_TOKEN: "t" }), "bearer-token")
  assert.deepEqual(notificationsAuthHeaders("GET", "/x", { BASE_NOTIFICATIONS_BEARER_TOKEN: "t", BASE_NOTIFICATIONS_API_KEY: "k" }), { Authorization: "Bearer t", "x-api-key": "k" })
  const { privateKey } = generateKeyPairSync("ed25519"); const jwk = privateKey.export({ format: "jwk" })
  const secret = Buffer.concat([Buffer.from(jwk.d, "base64url"), Buffer.from(jwk.x, "base64url")]).toString("base64")
  const env = { BASE_NOTIFICATIONS_CDP_KEY_ID: "id", BASE_NOTIFICATIONS_CDP_KEY_SECRET: secret }
  assert.equal(notificationsAuthMode(env), "cdp-jwt")
  assert.match(notificationsAuthHeaders("GET", "/x", env).Authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/)
})
