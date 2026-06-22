import { type NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || request.nextUrl.origin

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Toad Tracker - Frame Test</title>
        
        <!-- Farcaster Frame Meta Tags -->
        <meta property="fc:frame" content="vNext" />
        <meta property="fc:frame:image" content="${baseUrl}/api/og-image" />
        <meta property="fc:frame:button:1" content="Open Mini App" />
        <meta property="fc:frame:button:1:action" content="link" />
        <meta property="fc:frame:button:1:target" content="${baseUrl}" />
        <meta property="fc:frame:post_url" content="${baseUrl}/api/frame" />
        
        <!-- Open Graph Meta Tags -->
        <meta property="og:title" content="Toad Tracker" />
        <meta property="og:description" content="Track your Toby & Taboshi holdings" />
        <meta property="og:image" content="${baseUrl}/api/og-image" />
        <meta property="og:url" content="${baseUrl}" />
        
        <!-- Twitter Card Meta Tags -->
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Toad Tracker" />
        <meta name="twitter:description" content="Track your Toby & Taboshi holdings" />
        <meta name="twitter:image" content="${baseUrl}/api/og-image" />
      </head>
      <body style="font-family: Arial, sans-serif; padding: 20px; background: #001F3F; color: white; text-align: center;">
        <h1>🐸 Toad Tracker Frame Test</h1>
        <p>This is a test frame for the Toad Tracker mini app.</p>
        <p>Share this URL in Farcaster to test the frame functionality.</p>
        <a href="${baseUrl}" style="color: #7B61FF; text-decoration: none;">
          → Open Mini App Directly
        </a>
      </body>
    </html>
  `

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html" },
  })
}
