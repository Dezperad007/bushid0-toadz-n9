import type React from "react"
import type { Metadata, Viewport } from "next"
import { Raleway, Cinzel } from 'next/font/google'
import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { ErrorBoundary } from "@/components/error-boundary"
import { MobileErrorBoundary } from "@/components/mobile-error-boundary"
import { Providers } from "./providers"
import { ToadAgentChat } from "@/components/toad-agent-chat"
import { AppChrome } from "@/components/app-chrome"
import { WebPushPrompt } from "@/components/push/web-push-prompt"
import { Analytics } from "@vercel/analytics/next"
import { SpeedInsights } from "@vercel/speed-insights/next"

const raleway = Raleway({ subsets: ["latin"], variable: "--font-raleway" })
const cinzel = Cinzel({ subsets: ["latin"], variable: "--font-cinzel" })

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
const logoUrl = `${baseUrl}/bushido-toadz-logo.png`

export const metadata: Metadata = {
  title: "BushidØ Toadz - be bushido • study toad lore",
  description:
    "A community-made bushido toadz7 app on Base, inspired by Toadgod and Tobyworld lore, with daily riddles, lore, a leaderboard, a game and a vault.",
  keywords: ["bushido toadz7", "Base", "Farcaster", "Toad", "Bushido Toadz", "Bushido", "Tobyworld", "lore"],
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
      { url: '/bushido-toadz-logo.png', sizes: '1024x1024', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      { url: '/bushido-toadz-logo.png', sizes: '1024x1024', type: 'image/png' },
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
    title: "BushidØ Toadz - be bushido • study toad lore",
    description:
      "🌀 be bushido. study the lore. 🟦 toby · 🍃 taboshi · 🔺 patience — live markets, daily riddles, elemental runes and points for the toadgang. ⛩️",
    url: baseUrl,
    siteName: "BushidØ Toadz",
    images: [
      {
        url: `${baseUrl}/bushido-toadz-og.jpg`,
        width: 1200,
        height: 800,
        alt: "The Keeper's Journey - a Bushido toad ascends through the torii gates of Toby World",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "BushidØ Toadz - be bushido • study toad lore",
    description:
      "🌀 be bushido. study the lore. 🟦 toby · 🍃 taboshi · 🔺 patience — live markets, daily riddles, elemental runes and points for the toadgang. ⛩️",
    images: [`${baseUrl}/bushido-toadz-og.jpg`],
    creator: "@Bushid0toadz7",
    site: "@Bushid0toadz7",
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
  other: {
    // Farcaster Mini App embed (JSON format per latest spec)
    "fc:miniapp": JSON.stringify({
      version: "1",
      imageUrl: `${baseUrl}/bushido-toadz-og.jpg`,
      button: {
        title: "⛩️ bushidØ toadz may enter",
        action: {
          type: "launch_miniapp",
          name: "BushidØ Toadz",
          url: baseUrl,
          splashImageUrl: `${baseUrl}/api/app-icon?v=3`,
          splashBackgroundColor: "#001F3F",
        },
      },
    }),
    // Farcaster Frame embed (JSON format, backward compat)
    "fc:frame": JSON.stringify({
      version: "1",
      imageUrl: `${baseUrl}/bushido-toadz-og.jpg`,
      button: {
        title: "⛩️ bushidØ toadz may enter",
        action: {
          type: "launch_frame",
          name: "BushidØ Toadz",
          url: baseUrl,
          splashImageUrl: `${baseUrl}/api/app-icon?v=3`,
          splashBackgroundColor: "#001F3F",
        },
      },
    }),
    // Flat meta tags for clients that parse individual tags (Android/Base)
    "fc:frame:image": `${baseUrl}/bushido-toadz-og.jpg`,
    "fc:frame:button:1": "bushidØ toadz may enter",
    "fc:frame:button:1:action": "launch_frame",
    "fc:frame:button:1:target": JSON.stringify({
      type: "launch_frame",
      name: "BushidØ Toadz",
      url: baseUrl,
      splashImageUrl: `${baseUrl}/api/app-icon?v=3`,
      splashBackgroundColor: "#001F3F",
    }),
  },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#001F3F",
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${raleway.variable} ${cinzel.variable} antialiased`} suppressHydrationWarning>
      <head>

        <link rel="manifest" href="/manifest.json" />

        <meta name="base:app_id" content="68fd38613eacc16300ec1e94" />
        <meta
          name="talentapp:project_verification"
          content="d9f6198f279af55a422de4ecb5972a586b0b292272fc778730786fe7966d2b45c662bdee8123e7c7f18c6eabb9955ef6f0c5877568655ca53c26243e1ea1eb82"
        />
        <meta name="application-name" content="Bushido Toadz" />
        <meta name="apple-mobile-web-app-title" content="Bushido Toadz" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />

        <link rel="dns-prefetch" href="//farcaster.xyz" />
        <link rel="dns-prefetch" href="//coinbase.com" />
        <link rel="dns-prefetch" href="//basescan.org" />
      </head>
      <body className="font-sans" suppressHydrationWarning>
        {/* Base Builder script removed: base.org/js/base-builder.js now 404s (console error on every page). */}
        {/* app shell */}
        <ErrorBoundary>
          <MobileErrorBoundary>
            <Providers>
              <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} disableTransitionOnChange>
                <AppChrome />
                {children}
                <ToadAgentChat />
                <WebPushPrompt />
              </ThemeProvider>
            </Providers>
          </MobileErrorBoundary>
        </ErrorBoundary>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  )
}
