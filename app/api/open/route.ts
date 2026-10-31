import { NextResponse, type NextRequest } from "next/server"

/**
 * Deep link redirect for opening the mini app in Farcaster/Base clients.
 * 
 * Usage: Share https://bushidotoadz.world/api/open  
 * 
 * 
 * - Android Base app: uses go.cb-w.com universal link to open dapp browser
 * - iOS: uses Warpcast universal link  
 * - Desktop: redirects to the main app URL
 */
export async function GET(request: NextRequest) {
  const userAgent = request.headers.get("user-agent")?.toLowerCase() || ""
  const appUrl = "https://bushidotoadz.world"
  const encodedUrl = encodeURIComponent(appUrl)

  const isAndroid = /android/i.test(userAgent)
  const isIOS = /iphone|ipad|ipod/i.test(userAgent)

  if (isAndroid) {
    // Android: go.cb-w.com is a verified App Link for org.toshi, but Android only honors it on a
    // real user tap. An auto JS redirect lands on Coinbase's Branch page, which falls back to the
    // Play Store. So no auto-redirect: show a tap target.
    const baseAppUrl = `https://go.cb-w.com/dapp?cb_url=${encodedUrl}`
    // Serve an HTML page that triggers it, with manual fallback links.
    return new NextResponse(
      `<!DOCTYPE html><html><head>
        <meta charset="utf-8">
        <title>Open in Coinbase Wallet</title>
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <style>body{background:#001F3F;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center}a{color:#60a5fa;display:inline-block;margin:8px;padding:10px 20px;border:1px solid #60a5fa;border-radius:8px;text-decoration:none}</style>
      </head><body>
        <div>
          <p>Open Bushido Toadz in Coinbase Wallet</p>
          <p style="margin-top:16px"><a href="${baseAppUrl}">Open in Coinbase Wallet</a></p>
          <p><a href="${appUrl}">Continue in browser instead</a></p>
        </div>
      </body></html>`,
      { status: 200, headers: { "Content-Type": "text/html" } }
    )
  }

  if (isIOS) {
    // iOS: try cbwallet:// custom scheme first (bypasses iOS bug that routes to App Store)
    // Falls back to Warpcast universal link
    return new NextResponse(
      `<!DOCTYPE html><html><head>
        <meta charset="utf-8">
        <title>Opening Bushido Toadz...</title>
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <style>body{background:#001F3F;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center}a{color:#60a5fa;display:inline-block;margin:8px;padding:10px 20px;border:1px solid #60a5fa;border-radius:8px;text-decoration:none}</style>
      </head><body>
        <div>
          <p>Opening Bushido Toadz...</p>
          <p style="margin-top:16px"><a href="cbwallet://dapp?url=${encodedUrl}">Open in Base App</a></p>
          <p><a href="https://warpcast.com/~/frames/launch?domain=bushidotoadz.world">Open in Farcaster</a></p>
          <p><a href="${appUrl}">Continue in browser</a></p>
        </div>
        <script>
          setTimeout(function(){window.location.href="cbwallet://dapp?url=${encodedUrl}";},100);
          setTimeout(function(){window.location.href="${appUrl}";},2500);
        </script>
      </body></html>`,
      { status: 200, headers: { "Content-Type": "text/html" } }
    )
  }

  // Desktop: go straight to the app
  return NextResponse.redirect(appUrl, { status: 302 })
}
