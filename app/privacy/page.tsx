import type { Metadata } from "next"
import { LegalPage } from "@/components/legal-page"

export const metadata: Metadata = {
  title: "Privacy Policy · bushidø toadz7",
  description: "How bushidotoadz.world handles information.",
}

const X = "https://x.com/Bushid0toadz7"

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        bushidø toadz7 (bushidotoadz.world) is a community-made app for studying toad lore, playing daily riddles and
        games, earning points, and using wallet features on Base. This page explains, in plain English, what information
        the app handles and why.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Wallet addresses.</strong> If you connect a wallet or sign in with a wallet, we use your public wallet
          address to identify you, link your points and profile, and show your balances, NFTs and activity.
        </li>
        <li>
          <strong>Sign-in signatures.</strong> Signing in with a wallet asks you to sign a message that proves you own
          it. That signature is not a transaction and does not move any funds.
        </li>
        <li>
          <strong>Farcaster or Base app identity.</strong> If you open the app inside Farcaster or the Base app, we may
          receive your Farcaster ID (FID), username, display name and profile picture.
        </li>
        <li>
          <strong>Your profile.</strong> A display name you choose and a profile picture you upload. Uploaded pictures are
          stored with Vercel Blob.
        </li>
        <li>
          <strong>Activity and points.</strong> Points, streaks, riddle, game and share activity, leaderboard entries, and
          reward claim records (including the recipient address and transaction hash).
        </li>
        <li>
          <strong>Saved vault wallets.</strong> Wallet addresses and labels you choose to save in your vault.
        </li>
        <li>
          <strong>Notifications (optional).</strong> If you turn on notifications, we store the push subscription or
          notification token needed to send them.
        </li>
        <li>
          <strong>Toad Agent chat.</strong> Messages you send to the Toad Agent, along with wallet context it needs to
          answer, are processed by an AI model through Vercel AI Gateway.
        </li>
        <li>
          <strong>Saved on your device.</strong> Your browser's local storage keeps your sign-in session, wallet
          connection choices and small UI preferences.
        </li>
        <li>
          <strong>Technical data.</strong> Like most websites, our servers and rate limiting see technical details such as
          your IP address. Vercel Web Analytics and Speed Insights collect anonymous, aggregated visit and page-speed
          data without tracking cookies.
        </li>
      </ul>

      <h2>Why we use it</h2>
      <p>
        To sign you in, keep your profile, points and leaderboard, run the vault and wallet features, answer Toad Agent
        questions, send notifications you asked for, prevent abuse, and keep the app working well.
      </p>

      <h2>Services we use</h2>
      <ul>
        <li><strong>Vercel</strong> hosts the app, stores uploaded profile pictures, and provides analytics and speed data.</li>
        <li><strong>Supabase</strong> stores profiles, points, activity, claims, saved wallets and notification data.</li>
        <li><strong>Privy, Coinbase Wallet and WalletConnect</strong> help you connect and use a wallet.</li>
        <li><strong>Farcaster, the Base app and Neynar</strong> provide mini app identity and notifications.</li>
        <li>
          <strong>Base network providers</strong> such as Alchemy, Coinbase and public Base RPC nodes, plus NFT and market
          data sources, are used to read public blockchain data, balances and prices.
        </li>
        <li><strong>Vercel AI Gateway</strong> and the AI model behind it process Toad Agent messages.</li>
      </ul>
      <p>We don't sell your information or use it for advertising.</p>

      <h2>Wallets, keys and funds</h2>
      <p>
        We never hold or ask for your private keys or seed phrase, and we never take custody of your funds. Every
        transaction is approved by you in your own wallet.
      </p>

      <h2>Onchain data is public and permanent</h2>
      <p>
        Anything recorded on the Base blockchain, such as transactions, wallet addresses and token or NFT transfers, is
        public and permanent. Neither we nor anyone else can edit or delete it.
      </p>

      <h2>Children</h2>
      <p>
        This app is not directed at children under 13. If you believe a child under 13 has given us personal information,
        contact us and we'll delete it.
      </p>

      <h2>Your choices</h2>
      <p>
        You can use much of the app without connecting a wallet, disconnect your wallet, turn notifications off, and clear
        saved data in your browser. To ask about data linked to your wallet or profile, contact us.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about privacy? Reach us on X at{" "}
        <a href={X} target="_blank" rel="noopener noreferrer">
          @Bushid0toadz7
        </a>
        .
      </p>

      <h2>Changes</h2>
      <p>We may update this policy as the app changes. The "Last updated" date at the top shows when it last changed.</p>
    </LegalPage>
  )
}
