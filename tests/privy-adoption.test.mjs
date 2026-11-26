import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { chooseAdoptionTarget, ONBOARDING_WINDOW_MS, OAUTH_RETURN_WINDOW_MS, isPrivyOAuthReturn, resumedOnboardingSince, privyUserWalletAddress } from "../lib/privy/selection.ts"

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
  assert.match(src, /useConnectWallet\(\{/)
  assert.match(src, /useConnectOrCreateWallet\(\{/)
  assert.match(src, /onSuccess: \(\{ wallet \}\) => adopt\(wallet.address\)/)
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
  assert.match(src, /resumedOnboardingSince\(/)
  assert.match(src, /isPrivyOAuthReturn\(window\.location\.search\) \|\| hasPrivyOAuthReturnFlag\(\)/)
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
  // A half-finished Google/email session is adopted, not logged out.
  assert.match(onboard, /mode !== "fresh" && authenticated && !connectedRef\.current/)
  assert.match(onboard, /adopt\(existing\.address\)/)
  assert.match(onboard, /isEmbeddedWallet\(wallet\.walletClientType\)/)
  // Logout only when switching accounts or there is no wallet to finish: endPrivySession.
  assert.match(onboard, /await endPrivySession\(\)/)
  assert.match(src, /if \(authenticated\) await logout\(\)/)
  assert.match(onboard, /connectOrCreateWallet\(\)\s*\}, \[/)
  assert.match(src, /useLogin\(\{/)
  assert.match(src, /onComplete: \(\{ user \}\) => \{ if \(onboardingSinceRef\.current !== null\) adopt\(privyUserWalletAddress\(user\)\)/)
  assert.match(src, /connectedRef\.current = isConnected/)
  assert.match(src, /loginWithEmailOrSocial: \(\) => \{ void chooseOnboard\("fresh"\) \}/)
  const picker = await readFile(new URL("../components/privy/privy-wallet-picker.tsx", import.meta.url), "utf8")
  assert.match(picker, /privy\.loginWithEmailOrSocial\(\)/)
  assert.match(picker, /Use email or Google instead/)
})

test("re-login with the same Google account adopts the existing embedded wallet even if connectedAt is old", () => {
  const wallets = [{ address: B, connectedAt: now - 86_400_000, walletClientType: "privy" }]
  const state = { pendingAdopt: null, onboardingSince: now, currentAddress: null, now: now + 2_000 }
  assert.equal(chooseAdoptionTarget(wallets, state)?.address, B)
  // A stale injected connector is still never adopted.
  assert.equal(chooseAdoptionTarget([{ address: A, connectedAt: now - 86_400_000, walletClientType: "metamask" }], state), null)
})

test("privyUserWalletAddress prefers the embedded wallet on the user object", () => {
  assert.equal(privyUserWalletAddress({ wallet: { address: A } }), A)
  assert.equal(privyUserWalletAddress({
    linkedAccounts: [
      { type: "google_oauth", address: undefined },
      { type: "wallet", address: A, walletClientType: "metamask" },
      { type: "wallet", address: B, walletClientType: "privy" },
    ],
  }), B)
  assert.equal(privyUserWalletAddress({ linkedAccounts: [] }), undefined)
})

test("OAuth return detection still works when a caller passes the session flag after the URL was stripped", () => {
  assert.equal(resumedOnboardingSince(String(now), "", now + 1_000, true), now)
  assert.equal(resumedOnboardingSince(String(now), "", now + 1_000, false), null)
})

test("switching Google accounts never auto-adopts a leftover embedded wallet from the previous session", () => {
  const wallets = [{ address: B, connectedAt: now - 86_400_000, walletClientType: "privy" }]
  const state = { pendingAdopt: null, onboardingSince: now, currentAddress: null, now: now + 2_000, ignoreAddresses: [B] }
  assert.equal(chooseAdoptionTarget(wallets, state), null)
  // A success callback that still names the old wallet is also ignored.
  assert.equal(chooseAdoptionTarget(wallets, { ...state, pendingAdopt: B }), null)
  // A newly created wallet for the next account is adopted.
  const next = `0x${"c".repeat(40)}`
  assert.equal(chooseAdoptionTarget(
    [...wallets, { address: next, connectedAt: now + 10, walletClientType: "privy" }],
    state,
  )?.address, next)
})

test("bridge wiring: mid-create Connect retries setup instead of logging out; disconnect clears wagmi connectors", async () => {
  const src = await readFile(new URL("../components/privy/privy-bridge.tsx", import.meta.url), "utf8")
  const onboard = src.slice(src.indexOf("const chooseOnboard"), src.indexOf("const selectWallet"))
  assert.match(onboard, /void retryWalletSetup\(\)/)
  assert.match(onboard, /if \(!connectedRef\.current\) clearWagmiConnectionStorage\(\)/)
  assert.match(src, /onError: \(\) => cancelOnboardingRef\.current\(\)/)
  assert.match(src, /const cancelOnboarding = useCallback/)
  assert.match(src, /clearWagmiConnectionStorage\(\)/)
  const disconnect = src.slice(src.indexOf("const disconnect = useCallback"), src.indexOf("const isConnected =") > -1 ? src.indexOf("const waitingForWallet") : src.length)
  assert.match(disconnect, /clearWagmiConnectionStorage\(\)/)
  const entry = await readFile(new URL("../components/privy/privy-entry.tsx", import.meta.url), "utf8")
  assert.match(entry, /Still setting up your wallet/)
  assert.match(entry, /retryWalletSetup/)
  const corner = await readFile(new URL("../components/wallet/wallet-corner.tsx", import.meta.url), "utf8")
  // The Switch wallet trigger must stay tappable even while a session is loading.
  const trigger = corner.slice(corner.indexOf("aria-label=\"Wallet menu\"" ) - 80, corner.indexOf("aria-label=\"Wallet menu\"") + 40)
  assert.doesNotMatch(trigger, /disabled=\{isLoading\}/)
  assert.match(corner, /openPrivyWalletPicker/)
  assert.match(corner, /min-h-11 cursor-pointer/)
})
