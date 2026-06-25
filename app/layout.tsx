import type React from "react"
import type { Metadata } from "next"
import Script from "next/script"
import { Raleway, Cinzel } from 'next/font/google'
import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { ErrorBoundary } from "@/components/error-boundary"
import { MobileErrorBoundary } from "@/components/mobile-error-boundary"
import { Providers } from "./providers"
import { ToadAgentChat } from "@/components/toad-agent-chat"
import { DISPLAY_URL, FRAME_URL } from "@/lib/app-urls"

const raleway = Raleway({ subsets: ["latin"], variable: "--font-raleway" })
const cinzel = Cinzel({ subsets: ["latin"], variable: "--font-cinzel" })

// Pretty branded domain shown in posts/casts/OG/canonical (bushidøtoadtracker.world).
const baseUrl = DISPLAY_URL
// Signed Mini App / Frame domain used only for launch actions (toadtracker.vercel.app).
const frameUrl = FRAME_URL
const logoUrl = `${baseUrl}/bushido-toad-tracker-logo.png`

export const metadata: Metadata = {
  title: "Be BUSHIDO , Be Rewarded - Ancient Toad Wisdom",
  description:
    "Be BUSHIDO , Be Rewarded - Track TOBY, TABOSHI, and PATIENCE token holders with real-time market data. Earn points, claim rewards, and discover ancient toad lore!",
  keywords: ["TOBY", "TABOSHI", "PATIENCE", "Base", "Farcaster", "Coinbase", "DeFi", "Toad", "Tracker", "Bushido"],
  authors: [{ name: "Toad Gang" }],
  creator: "Toad Gang",
  publisher: "Toad Gang",
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48', type: 'image/x-icon' },
      { url: '/icon-48.png', sizes: '48x48', type: 'image/png' },
      { url: '/icon-72.png', sizes: '72x72', type: 'image/png' },
      { url: '/icon-96.png', sizes: '96x96', type: 'image/png' },
      { url: '/icon-144.png', sizes: '144x144', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { url: '/bushido-toad-tracker-logo.png', sizes: '1024x1024', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      { url: '/bushido-toad-tracker-logo.png', sizes: '1024x1024', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    other: [
      {
        rel: 'apple-touch-startup-image',
        url: '/splash-icon.png',
      },
    ],
  },
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  metadataBase: new URL(baseUrl),
  alternates: {
    canonical: baseUrl,
  },
  openGraph: {
    title: "Be BUSHIDO , Be Rewarded",
    description:
      "Be BUSHIDO , Be Rewarded - Track TOBY, TABOSHI, and PATIENCE tokens with real-time market data. Earn points and discover ancient toad lore!",
    url: baseUrl,
    siteName: "Bushido Toad Tracker",
    images: [
      {
        url: `${baseUrl}/bushido-toad-tracker-og.jpg`,
        width: 1200,
        height: 630,
        alt: "Mystical toads guard the ancient scroll - Bushido Toad Tracker",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Be BUSHIDO , Be Rewarded",
    description:
      "Be BUSHIDO , Be Rewarded - Track TOBY, TABOSHI, and PATIENCE tokens with real-time market data. Earn points and discover ancient toad lore!",
    images: [`${baseUrl}/bushido-toad-tracker-og.jpg`],
    creator: "@toadgod1017",
    site: "@toadgod1017",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    google: "your-google-verification-code",
  },
  other: {
    // Farcaster Mini App embed (JSON format per latest spec).
    // Launch action URL MUST stay on the signed frame domain (frameUrl).
    "fc:miniapp": JSON.stringify({
      version: "1",
      imageUrl: `${frameUrl}/api/app-icon`,
      button: {
        title: "Open Toad Tracker",
        action: {
          type: "launch_miniapp",
          name: "Bushido Toad Tracker",
          url: frameUrl,
          splashImageUrl: `${frameUrl}/api/app-icon`,
          splashBackgroundColor: "#001F3F",
        },
      },
    }),
    // Farcaster Frame embed (JSON format, backward compat)
    "fc:frame": JSON.stringify({
      version: "1",
      imageUrl: `${frameUrl}/api/app-icon`,
      button: {
        title: "Open Toad Tracker",
        action: {
          type: "launch_frame",
          name: "Bushido Toad Tracker",
          url: frameUrl,
          splashImageUrl: `${frameUrl}/api/app-icon`,
          splashBackgroundColor: "#001F3F",
        },
      },
    }),
    // Flat meta tags for clients that parse individual tags (Android/Base)
    "fc:frame:image": `${frameUrl}/api/app-icon`,
    "fc:frame:button:1": "Open Toad Tracker",
    "fc:frame:button:1:action": "launch_frame",
    "fc:frame:button:1:target": JSON.stringify({
      type: "launch_frame",
      name: "Bushido Toad Tracker",
      url: frameUrl,
      splashImageUrl: `${frameUrl}/api/app-icon`,
      splashBackgroundColor: "#001F3F",
    }),

    "og:title": "Bushido Toad Tracker - Be Bushido, Earn Rewards",
    "og:description": "Track TOBY, TABOSHI, and PATIENCE tokens with real-time market data. Earn points, claim rewards!",
    "og:image": `${baseUrl}/bushido-toad-tracker-og.jpg`,
  },
    generator: 'v0.app'
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${raleway.variable} ${cinzel.variable} antialiased`} suppressHydrationWarning>
      <head>
        <link rel="icon" href="/favicon.ico" type="image/x-icon" sizes="48x48" />
        <link rel="icon" href="/icon-48.png" type="image/png" sizes="48x48" />
        <link rel="icon" href="/icon-72.png" type="image/png" sizes="72x72" />
        <link rel="icon" href="/icon-96.png" type="image/png" sizes="96x96" />
        <link rel="icon" href="/icon-144.png" type="image/png" sizes="144x144" />
        <link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192" />
        <link rel="icon" href="/icon-512.png" type="image/png" sizes="512x512" />
        <link rel="icon" href="/bushido-toad-tracker-logo.png" type="image/png" sizes="1024x1024" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
        <link rel="apple-touch-icon" href="/bushido-toad-tracker-logo.png" sizes="1024x1024" />
        <link rel="apple-touch-startup-image" href="/splash-icon.png" />

        <link rel="shortcut icon" href="/favicon.ico" />

        <link rel="manifest" href="/manifest.json" />

        <meta name="base:app_id" content="68fd38613eacc16300ec1e94" />
        <meta
          name="talentapp:project_verification"
          content="d9f6198f279af55a422de4ecb5972a586b0b292272fc778730786fe7966d2b45c662bdee8123e7c7f18c6eabb9955ef6f0c5877568655ca53c26243e1ea1eb82"
        />
        <meta name="application-name" content="Toad Tracker" />
        <meta name="apple-mobile-web-app-title" content="Toad Tracker" />
        <meta name="theme-color" content="#001F3F" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"
        />

        <link rel="dns-prefetch" href="//farcaster.xyz" />
        <link rel="dns-prefetch" href="//coinbase.com" />
        <link rel="dns-prefetch" href="//basescan.org" />
      </head>
      <body className="font-sans" suppressHydrationWarning>
        {/* Base Builder tracking - loaded via next/script to avoid raw <script> render errors */}
        <Script
          src="https://www.base.org/js/base-builder.js"
          data-base-builder-id="bc_t3g7mv1a"
          strategy="afterInteractive"
        />
        <ErrorBoundary>
          <MobileErrorBoundary>
            <Providers>
              <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} disableTransitionOnChange>
                {children}
                <ToadAgentChat />
              </ThemeProvider>
            </Providers>
          </MobileErrorBoundary>
        </ErrorBoundary>
      </body>
    </html>
  )
}
