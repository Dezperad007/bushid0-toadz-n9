import type { Metadata } from "next"
import Link from "next/link"
import { LegalPage } from "@/components/legal-page"

export const metadata: Metadata = {
  title: "Terms of Use · bushidø toadz7",
  description: "Terms of use for bushidotoadz.world.",
}

const X = "https://x.com/Bushid0toadz7"

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Use">
      <p>
        Welcome to bushidø toadz7 (bushidotoadz.world). By using the app, you agree to these terms. If you don't agree,
        please don't use the app.
      </p>

      <h2>A fan-made community project</h2>
      <p>
        bushidø toadz7 is a community-made, fan-made project inspired by the lore and art of Toadgod and Tobyworld. Lore,
        characters and art belong to their creators. Some features and story lines are fan additions, not canon.
      </p>

      <h2>Provided as-is</h2>
      <p>
        The app is provided "as is" and "as available", with no warranties of any kind. Features, points, rewards and
        leaderboards may change, pause or end at any time. Market data and AI answers may be delayed, incomplete or
        wrong.
      </p>

      <h2>Your wallet and transactions</h2>
      <p>
        You are responsible for your own wallet, your keys and every transaction you approve, including sends, swaps and
        claims. Blockchain transactions can't be reversed. Always check the details in your wallet before you confirm. We
        never hold your private keys or funds.
      </p>

      <h2>No financial advice</h2>
      <p>
        Nothing in the app, including market data, lore and Toad Agent answers, is financial, investment, tax or legal
        advice. Make your own decisions.
      </p>

      <h2>Acceptable use</h2>
      <p>Please don't:</p>
      <ul>
        <li>cheat, farm points with bots or fake accounts, or manipulate leaderboards;</li>
        <li>impersonate others or upload content you don't have the right to use;</li>
        <li>harass or abuse other users;</li>
        <li>try to break, overload or get unauthorized access to the app or its servers;</li>
        <li>use the app for anything illegal.</li>
      </ul>
      <p>We may remove points, content or access for anyone who breaks these rules.</p>

      <h2>Limitation of liability</h2>
      <p>
        To the fullest extent allowed by law, the people who make and run bushidø toadz7 are not liable for any loss or
        damage that comes from using, or not being able to use, the app, including lost points, data or funds, or
        transactions you approve.
      </p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of the State of Florida, USA.</p>

      <h2>Changes</h2>
      <p>
        We may update these terms. The "Last updated" date at the top shows when they last changed. Continuing to use the
        app after a change means you accept the updated terms.
      </p>

      <h2>Contact</h2>
      <p>
        Questions? Reach us on X at{" "}
        <a href={X} target="_blank" rel="noopener noreferrer">
          @Bushid0toadz7
        </a>
        . See also our <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </LegalPage>
  )
}
