import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { chooseAdoptionTarget, ONBOARDING_WINDOW_MS, OAUTH_RETURN_WINDOW_MS, isPrivyOAuthReturn, resumedOnboardingSince } from "../lib/privy/selection.ts"

const A = `0x${"a".repeat(40)}`
const B = `0x${"b".repeat(40)}`
const now = 1_000_000_000

test("after disconnect, pressing Connect never adopts the stale remembered wallet", () => {
  // The old injected connector is still listed, connected long before the click.
  const wallets = [{ address: A, connectedAt: now - 3_600_000 }]
  assert.equal(chooseAdoptionTarget(wallets, { pendingAdopt: null, onboardingSince: now, currentAddress: null, now: now + 50 }), null)
})

test("the wallet named by Privy's success callback is adopted, even if it was connected before", () => {
  const wallets = [{ address: A, connectedAt: now - 3_600_000 }, { address: B, connectedAt: now - 10 }]
  assert.equal(chooseAdoptionTarget(wallets, { pendingAdopt: A.toUpperCase().replace("0X", "0x"), onboardingSince: now, currentAddress: null, now })?.address, A)
})

test("a pending adoption waits until the wallet appears in the list", () => {
  assert.equal(chooseAdoptionTarget([{ address: A, connectedAt: now }], { pendingAdopt: B, onboardingSince: now, currentAddress: null, now }), null)
})

test("fallback: the wallet connected after the click wins (Connect another wallet switches to it)", () => {
  const wallets = [{ address: A, connectedAt: now - 60_000 }, { address: B, connectedAt: now + 2_000 }]
  assert.equal(chooseAdoptionTarget(wallets, { pendingAdopt: null, onboardingSince: now, currentAddress: A, now: now + 2_500 })?.address, B)
  // The already-active wallet refreshing its timestamp is not a switch.
  assert.equal(chooseAdoptionTarget([{ address: A, connectedAt: now + 1 }], { pendingAdopt: null, onboardingSince: now, currentAddress: A, now: now + 5 }), null)
})

test("the onboarding window expires and no click means no adoption", () => {
  const wallets = [{ address: B, connectedAt: now + 1 }]
  assert.equal(chooseAdoptionTarget(wallets, { pendingAdopt: null, onboardingSince: now, currentAddress: null, now: now + ONBOARDING_WINDOW_MS }), null)
  assert.equal(chooseAdoptionTarget(wallets, { pendingAdopt: null, onboardingSince: null, currentAddress: null, now }), null)
})

test("bridge wiring: Connect does not clear the disconnected flag before a choice; disconnect forgets external connectors", async () => {
  const src = await readFile(new URL("../components/privy/privy-bridge.tsx", import.meta.url), "utf8")
  const onboard = src.slice(src.indexOf("const chooseOnboard"), src.indexOf("const selectWallet"))
  assert.doesNotMatch(onboard, /setUserDisconnected\(false\)|markPrivyDisconnected\(false\)/)
  assert.match(src, /useConnectWallet\(\{ onSuccess/)
  assert.match(src, /useConnectOrCreateWallet\(\{ onSuccess/)
  const disconnect = src.slice(src.indexOf("const disconnect = useCallback"), src.indexOf("const isConnected ="))
  assert.match(disconnect, /wallet\.disconnect\(\)/)
  assert.match(disconnect, /logout\(\)/)
})

test("the Switch wallet picker renders inside the Privy bridge context", async () => {
  const src = await readFile(new URL("../components/privy/privy-provider-stack.tsx", import.meta.url), "utf8")
  const open = src.indexOf("<PrivyBridge>"), close = src.indexOf("</PrivyBridge>"), picker = src.indexOf("<PrivyWalletPicker")
  assert.ok(open !== -1 && close !== -1 && picker > open && picker < close, "PrivyWalletPicker must be a descendant of PrivyBridge")
})

test("Google/social redirect return: the saved Connect click resumes only on the OAuth return load", () => {
  const ret = "?privy_oauth_state=s&privy_oauth_code=c&privy_oauth_provider=google"
  assert.equal(isPrivyOAuthReturn(ret), true)
  assert.equal(isPrivyOAuthReturn("?notif=daily"), false)
  assert.equal(resumedOnboardingSince(String(now), ret, now + 90_000), now)
  // A plain reload never resumes onboarding (stale wallets stay un-adopted after Disconnect).
  assert.equal(resumedOnboardingSince(String(now), "", now + 1_000), null)
  assert.equal(resumedOnboardingSince(null, ret, now), null)
  assert.equal(resumedOnboardingSince("junk", ret, now), null)
  assert.equal(resumedOnboardingSince(String(now), ret, now + OAUTH_RETURN_WINDOW_MS), null)
})

test("after Disconnect, the embedded wallet from a Google login (connected after the redirect) is adopted", () => {
  // Picker took 5 minutes: longer than the in-page window, inside the OAuth return window.
  const wallets = [{ address: B, connectedAt: now + 300_000, walletClientType: "privy" }]
  const state = { pendingAdopt: null, onboardingSince: now, currentAddress: null, now: now + 301_000 }
  assert.equal(chooseAdoptionTarget(wallets, state), null)
  assert.equal(chooseAdoptionTarget(wallets, { ...state, windowMs: OAUTH_RETURN_WINDOW_MS })?.address, B)
})

test("bridge wiring: Connect saves the onboarding marker; the bridge resumes it on OAuth return; adopt/disconnect clear it", async () => {
  const src = await readFile(new URL("../components/privy/privy-bridge.tsx", import.meta.url), "utf8")
  const onboard = src.slice(src.indexOf("const chooseOnboard"), src.indexOf("const selectWallet"))
  assert.match(onboard, /markPrivyOnboarding\(onboardingSinceRef\.current\)/)
  assert.match(src, /resumedOnboardingSince\(readPrivyOnboarding\(\), window\.location\.search/)
  assert.match(src, /useRef<number \| null>\(resumedSince\)/)
  const disconnect = src.slice(src.indexOf("const disconnect = useCallback"), src.indexOf("const isConnected ="))
  assert.match(disconnect, /markPrivyOnboarding\(null\)/)
  const adoption = src.slice(src.indexOf("if (adoptTarget) {"), src.indexOf("if (userDisconnected) {\n      if (selectedRef"))
  assert.match(adoption, /markPrivyOnboarding\(null\)/)
  assert.match(adoption, /markPrivyDisconnected\(false\)/)
})

test("wallet selector: with nothing connected every entry opens the full login (wallets + email + Google)", async () => {
  const src = await readFile(new URL("../components/privy/privy-bridge.tsx", import.meta.url), "utf8")
  const onboard = src.slice(src.indexOf("const chooseOnboard"), src.indexOf("const selectWallet"))
  // Wallet-only modals (connectWallet / linkWallet) only while a wallet is connected here.
  assert.match(onboard, /mode === "wallets" && connectedRef\.current\) \{ connectWallet/)
  assert.match(onboard, /authenticated && connectedRef\.current\) \{ linkWallet/)
  // A half-finished Privy session is ended so the full login shows, then the full login opens.
  assert.match(onboard, /if \(authenticated\) \{\s*try \{ await logout\(\) \}/)
  assert.match(onboard, /connectOrCreateWallet\(\)\s*\}, \[/)
  assert.match(src, /connectedRef\.current = isConnected/)
  assert.match(src, /loginWithEmailOrSocial: \(\) => \{ void chooseOnboard\("fresh"\) \}/)
  const picker = await readFile(new URL("../components/privy/privy-wallet-picker.tsx", import.meta.url), "utf8")
  assert.match(picker, /privy\.loginWithEmailOrSocial\(\)/)
  assert.match(picker, /Use email or Google instead/)
})
