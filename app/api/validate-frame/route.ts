import { type NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || request.nextUrl.origin

  // Generate a simple frame for testing
  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Toad Tracker - Context Test Frame</title>
        
        <!-- Farcaster Frame Meta Tags -->
        <meta property="fc:frame" content="vNext" />
        <meta property="fc:frame:image" content="${baseUrl}/api/og-image?test=context" />
        <meta property="fc:frame:button:1" content="Test Context" />
        <meta property="fc:frame:button:1:action" content="link" />
        <meta property="fc:frame:button:1:target" content="${baseUrl}/context-test" />
        
        <!-- Open Graph Meta Tags -->
        <meta property="og:title" content="Toad Tracker - Context Test" />
        <meta property="og:description" content="Test Farcaster context loading" />
        <meta property="og:image" content="${baseUrl}/api/og-image?test=context" />
      </head>
      <body style="font-family: Arial, sans-serif; padding: 20px; background: #001F3F; color: white; text-align: center;">
        <h1>🧪 Context Test Frame</h1>
        <p>Click "Test Context" to check if Farcaster context is properly loaded.</p>
        <p>This will open the context testing page with detailed information.</p>
        
        <div style="margin: 20px 0; padding: 15px; background: #7B61FF; border-radius: 8px;">
          <strong>Testing Instructions:</strong><br>
          1. Share this URL in Farcaster<br>
          2. Click the "Test Context" button<br>
          3. Review the context test results
        </div>
        
        <a href="${baseUrl}/context-test" style="color: #7B61FF; text-decoration: none;">
          → Open Context Test Directly
        </a>
      </body>
    </html>
  `

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html" },
  })
}
