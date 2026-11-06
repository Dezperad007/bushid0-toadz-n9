# Privy onboarding setup

Privy is opt-in. Until the **public** `NEXT_PUBLIC_PRIVY_APP_ID` build-time variable is set, Bushido Toadz keeps its existing wallet picker, Coinbase/WalletConnect providers, Farcaster SDK wallet, and Quick Auth. No deployment or cloud setting is included in this branch.

After creating the Privy app and configuring the dashboard below, set the public app ID in the environment for every deployment you want to enable it in, then request a deployment. Do not put this browser-exposed value in source or send an app secret to this integration. A Privy app secret is not needed: Bushido keeps its existing server-verified nonce/SIWE wallet session. Never store a distribution-wallet key in Privy or in `NEXT_PUBLIC_*`.

## Privy dashboard

1. Create/choose a **Bushido Toadz** application and copy its **App ID** (not App Secret).
2. **Configuration → UI components / Appearance**
   - App name: `Bushido Toadz`.
   - Logo: `https://bushidotoadz.world/bushido-toad-tracker-logo.png` (PNG).
   - Brand/accent color: `#e0b23a`.
   - Background/theme: `#001F3F` when custom theming is available; otherwise choose **Dark**. The provider explicitly supplies navy/gold colors; Privy can derive secondary colors itself, so visually check the live modal before rollout.
   - Do not add a purple brand/accent theme.
3. **Configuration → Authentication → Login methods**
   - Enable **Email** and **External wallets**. Google and Apple remain hidden until their OAuth providers are enabled below, so users are never offered a login that cannot work.
   - Do not enable Farcaster/social-Farcaster login here: the mini-app path stays entirely with the Farcaster SDK and Quick Auth.
   - The code offers Coinbase Wallet, Base Account (formerly Coinbase Smart Wallet), MetaMask, WalletConnect, and other detected Ethereum wallets. Configure/enable those external connectors in the dashboard. For WalletConnect to appear and work, provide the app's existing public `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` where Privy's dashboard requests a WalletConnect Cloud project ID; the frontend forwards that env variable too.
   - For production OAuth, add the app's own Google Web OAuth client and Apple Services ID credentials. Set the authorized OAuth redirect/callback URI for each provider to `https://auth.privy.io/api/v1/oauth/callback`.
4. **Configuration → App settings → Domains / Allowed origins** (wording may differ)
   - Add `https://bushidotoadz.world` and, if served publicly, `https://www.bushidotoadz.world`.
   - Add the existing deployed origins `https://toadtracker.vercel.app` and `https://bushid0toadtracker.vercel.app` only if they should support Privy too.
   - For local testing only, add `http://localhost:3000` (include the actual port you use). Allowed-domain checks apply to iframe parents too; Coinbase's in-app browser is supported as a browser wallet path, not a mini app.
   - Add each stable Vercel preview origin used for testing. Do not rely on an excessively broad wildcard without considering the domains any matching deployment could expose. Test previews before production.
   - Keep only intended app URLs listed when moving to production.
5. **Wallet infrastructure → Embedded wallets**
   - Enable **Ethereum / EVM** embedded wallets. Solana is not part of this branch.
   - Automatic creation: **for users who do not have an existing wallet** (`createOnLogin: "users-without-wallets"`). This matches social/email onboarding without creating a duplicate wallet for an external-wallet connection.
   - Configure a genuine recovery option for new devices. The recommended recovery flow must be tested and users must be warned not to lose/recreate recovery access; the wallet is real and owns real assets. No server export/private-key endpoint has been added.
   - Default network: **Base (8453)**. Supported networks: Base and Base Sepolia (84532) as used by the app. Embedded and external wallets are switched to Base on selection.
   - Keep transaction confirmations enabled. The app hides only the embedded-wallet **wallet-session login** confirmation; the transaction flow still presents choices to the user and the user must confirm every payment/swap in the wallet. No session/delegated spending permission was added.
   - Smart accounts, gas sponsorship, delegated spending, Paymasters, and on-ramps are not required and were not configured.
6. Make sure the dashboard brand name, logo, enabled methods, chains, and origins match the runtime config before setting the app ID in a deployment.

## Runtime and identity behavior

- `sdk.isInMiniApp()` is resolved before selecting a provider tree when Privy is configured. A real Farcaster/Base host **never mounts Privy**: it keeps the app's existing SDK wallet and Quick Auth.
- Regular browsers, installed PWAs, mobile web, and Coinbase Wallet's ordinary in-app browser use Privy if configured. External wallets are connected with `connectOrCreateWallet` to avoid an unnecessary second Privy-SIWE signature.
- Privy email authentication is onboarding only. The resulting embedded EVM wallet has its own deterministic Bushido `walletToFid` identity. Every external or embedded active wallet goes through the existing Bushido server nonce + SIWE verification and 7-day wallet session. The first session request after a selected wallet connects occurs automatically; a later action reuses it. Referral/profile data and claims remain address-based; different addresses are not joined just because they share a Privy account.
- A rejected wallet-session signature is not continually replayed. Open the wallet menu to retry explicitly. If an action's first server response triggers one sign-in attempt, the wallet-state effect doesn't re-open a second request. Automatic reconnect uses the selected address only, and explicit disconnect suppresses automatic reconnection/profile hydration.

## Local checks

```sh
pnpm exec tsc --noEmit
node --test tests/privy-routing.test.mjs tests/privy-state.test.mjs tests/privy-session-dispatch.test.mjs
node --experimental-strip-types --test tests/*.test.ts
# Optional build-only placeholders; these are not credentials.
SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co SUPABASE_SERVICE_ROLE_KEY=placeholder-only pnpm run build
```

The session-dispatch test uses the explicit `esbuild` development-only test dependency on a tiny temporary fixture. It uses mocked HTTP/signatures and executes no real transaction or server validation. The production build used those placeholders only, completed all 75 static pages successfully, and emitted a third-party viem/ox Tempo dynamic-import warning. No secret value is in the command.

## Manual acceptance testing (requires your app ID)

1. Confirm that **without the app ID**, regular web flow and Coinbase/Base/Farcaster behavior look unchanged.
2. Browser: connect Coinbase Wallet, Base Account, MetaMask, and WalletConnect; check that one wallet-session request appears, points/profile work, and reload restores the same address.
3. New user: sign in via email; verify an embedded EVM address appears and wallet-session signing happens without a payment transaction.
4. Switch between two external/embedded wallets; verify displayed balances/points/profile/vault/claim eligibility match the selected address and never retain the previous wallet's session.
5. Decline a session signature; no loop or second immediate popup. Retry from the wallet menu. Disconnect; reload; no automatic reconnection or points award.
6. Farcaster and Base App: no Privy UI/network calls, the existing add-app/notifications behavior still works, Quick Auth and existing SDK signing work.
7. Coinbase Wallet in-app browser: connect the browser wallet, switch to Base, earn a non-transactional points action, edit/save a profile, and inspect claim preflight only. **Do not make a payment as a smoke test.**
8. Test mobile Safari (PWA) and a real mobile deep-link/WalletConnect round trip. Test every OAuth callback origin and any preview deployment you will approve.

## Known limits before production

- The public App ID responded successfully to Privy metadata lookup. OAuth, embedded recovery, account switching and mobile deep links still require real-device testing; automated checks cannot prove those external behaviours. Allowed domains were unrestricted when checked and must be restricted to intended app origins.
- Existing claims transaction and distribution/payout implementation were not altered. This branch does not demonstrate a real payout and must not be used as approval to transfer funds.
- The selected wallet provider now supplies signing calls via the existing guard layer. The agent was also updated to use that shared layer. All such integrations need a manual real-device check before rollout.

- `viem` is aligned to `2.57.13` for `@privy-io/wagmi` while the existing `wagmi 2.12.17` and Farcaster `0.1.10` are preserved. Privy is dynamically loaded only outside detected mini-app hosts. Existing npm/pnpm peer warnings (React 18-era OnchainKit/wagmi peer constraints against React 19 and older Farcaster package peers) remain and need real-device verification before approval. No Solana integration was added.
