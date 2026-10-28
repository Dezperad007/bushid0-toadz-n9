import { type NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || request.nextUrl.origin

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Toad Tracker - Farcaster Test Frame</title>
        
        <!-- Farcaster Frame Meta Tags -->
        <meta property="fc:frame" content="vNext" />
        <meta property="fc:frame:image" content="${baseUrl}/api/og-image?test=farcaster" />
        <meta property="fc:frame:button:1" content="Open Test App" />
        <meta property="fc:frame:button:1:action" content="link" />
        <meta property="fc:frame:button:1:target" content="${baseUrl}/farcaster-test" />
        <meta property="fc:frame:button:2" content="Open Main App" />
        <meta property="fc:frame:button:2:action" content="link" />
        <meta property="fc:frame:button:2:target" content="${baseUrl}" />
        
        <!-- Open Graph Meta Tags -->
        <meta property="og:title" content="Toad Tracker - Farcaster Test" />
        <meta property="og:description" content="Test Farcaster SDK integration and environment" />
        <meta property="og:image" content="${baseUrl}/api/og-image?test=farcaster" />
        <meta property="og:url" content="${baseUrl}/api/test-frame" />
        
        <!-- Twitter Card Meta Tags -->
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Toad Tracker - Farcaster Test" />
        <meta name="twitter:description" content="Test Farcaster SDK integration" />
        <meta name="twitter:image" content="${baseUrl}/api/og-image?test=farcaster" />
      </head>
      <body style="font-family: Arial, sans-serif; padding: 20px; background: #001F3F; color: white; text-align: center;">
        <h1>🧪 Farcaster Test Frame</h1>
        <p>This frame will help you test the Toad Tracker app in the Farcaster environment.</p>
        
        <div style="margin: 20px 0; padding: 15px; background: #7B61FF; border-radius: 8px;">
          <strong>Testing Instructions:</strong><br>
          1. Share this URL in Farcaster<br>
          2. Click "Open Test App" to run diagnostics<br>
          3. Click "Open Main App" to test the actual app<br>
          4. Compare results between environments
        </div>
        
        <div style="margin: 20px 0; padding: 15px; background: #1652F0; border-radius: 8px;">
          <strong>What This Tests:</strong><br>
          • SDK import and initialization<br>
          • User context detection<br>
          • Capabilities availability<br>
          • Environment detection<br>
          • API connectivity
        </div>
        
        <div style="margin-top: 20px;">
          <a href="${baseUrl}/farcaster-test" style="color: #7B61FF; text-decoration: none; margin-right: 20px;">
            → Open Test App Directly
          </a>
          <a href="${baseUrl}" style="color: #7B61FF; text-decoration: none;">
            → Open Main App Directly
          </a>
        </div>
      </body>
    </html>
  `

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html" },
  })
}
