// The header and the toad agent must share one wallet: connect, switch and
// disconnect in either place update both. Source + flag tests (no secrets).
import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8")

test("one AppWalletProvider is mounted in both Privy and legacy trees", async () => {
  const providers = await read("app/providers.tsx")
  assert.match(providers, /import \{ AppWalletProvider \} from "@\/components\/wallet\/app-wallet-provider"/)
  assert.equal([...providers.matchAll(/<AppWalletProvider>\{children\}<\/AppWalletProvider>/g)].length, 2)
  const hook = await read("components/wallet/app-wallet-provider.tsx")
  assert.match(hook, /useWallet\(sdk, isFarcasterEnvironment\)/)
  assert.match(hook, /requestConnect/)
  assert.match(hook, /requestSwitch/)
  assert.match(hook, /openPrivyWalletPicker/)
  assert.match(hook, /privy\.login\(\)/)
  // Host environments (Coinbase Wallet browser, Farcaster) connect immediately; the web picker stays for browsers with a choice.
  assert.match(hook, /!isFarcasterEnvironment && !isCoinbaseEnvironment && wallet\.walletOptions\.length > 1/)
})

test("header, agent, vault, game and leaderboard use the shared hook, not a second useWallet()", async () => {
  const files = [
    "app/page.tsx",
    "components/toad-agent-chat.tsx",
    "app/vault/page.tsx",
    "app/game/page.tsx",
    "app/leaderboard/page.tsx",
  ]
  for (const f of files) {
    const src = await read(f)
    assert.match(src, /useAppWallet\(\)/, `${f} reads the shared wallet`)
    assert.doesNotMatch(src, /useWallet\(sdk/, `${f} must not start its own useWallet instance`)
  }
  const page = await read("app/page.tsx")
  assert.match(page, /wallet\.requestConnect\(\)/)
  assert.doesNotMatch(page, /<WalletPicker/)
  const chrome = await read("components/app-chrome.tsx")
  assert.match(chrome, /wallet\.requestConnect\(\)/)
  assert.match(chrome, /wallet\.requestSwitch\(\)/)
  const layout = await read("app/layout.tsx")
  assert.match(layout, /<AppChrome \/>/)
  const chat = await read("components/toad-agent-chat.tsx")
  assert.match(chat, /!isConnected \?/)
  assert.match(chat, /onConnect=\{\(\) => appWallet\.requestConnect\(\)\}/)
  assert.doesNotMatch(chat, /userDisconnected \? null/)
})

test("agent drops the previous wallet's chat when the shared address changes", async () => {
  const chat = await read("components/toad-agent-chat.tsx")
  assert.match(chat, /lastPondRef/)
  assert.match(chat, /setMessages\(\[\]\)/)
})

test("disconnect flag notifies every listener, so a later Connect is not stuck on Welcome", async () => {
  const providers = await read("lib/wallet-providers.ts")
  assert.match(providers, /export const WALLET_DISCONNECT_FLAG_EVENT/)
  assert.match(providers, /window\.dispatchEvent\(new Event\(WALLET_DISCONNECT_FLAG_EVENT\)\)/)
  const hook = await read("hooks/use-legacy-wallet.ts")
  assert.match(hook, /WALLET_DISCONNECT_FLAG_EVENT/)
  assert.match(hook, /addEventListener\(WALLET_DISCONNECT_FLAG_EVENT/)
  assert.doesNotMatch(hook, /useMemo\(\(\) => \(isHydrated \? wasUserDisconnected/)
})

