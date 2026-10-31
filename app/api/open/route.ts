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
    // Android: the go.cb-w.com universal link reliably opens the dapp inside the
    // Base/Coinbase app's browser. intent:// with a package name is unreliable
    // (it depends on the app's intent filters and exact package), which is why the
    // previous approach failed to open the app.
    // intent:// for cbwallet://dapp (package org.toshi): Chrome opens the installed app directly
    // and only uses the store/universal-link fallback when it isn't installed.
    const universal = `https://go.cb-w.com/dapp?cb_url=${encodedUrl}`
    const baseAppUrl = `intent://dapp?url=${encodedUrl}#Intent;scheme=cbwallet;package=org.toshi;S.browser_fallback_url=${encodeURIComponent(universal)};end`
    // Serve an HTML page that triggers it, with manual fallback links.
    return new NextResponse(
      `<!DOCTYPE html><html><head>
        <meta charset="utf-8">
        <title>Opening in Base App...</title>
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <style>body{background:#001F3F;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center}a{color:#60a5fa;display:inline-block;margin:8px;padding:10px 20px;border:1px solid #60a5fa;border-radius:8px;text-decoration:none}</style>
      </head><body>
        <div>
          <p>Opening Bushido Toadz in Base App...</p>
          <p style="margin-top:16px"><a href="${baseAppUrl}">Tap here if it didn't open</a></p>
          <p><a href="${appUrl}">Continue in browser instead</a></p>
        </div>
        <script>window.location.href="${baseAppUrl}";</script>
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
