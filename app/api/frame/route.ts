import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  // Handle GET requests to the frame endpoint
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"

  // Use the same mystical toad scroll image for all frame components
  const sharedImageUrl = `${baseUrl}/toad-scroll-share.jpeg?v=2`

  // Create the Mini App Embed JSON according to specification
  const miniAppEmbed = {
    version: "next",
    imageUrl: sharedImageUrl, // Updated to use shared mystical scroll image
    button: {
      title: "⛩️ enter the pond",
      action: {
        type: "launch_frame",
        name: "Bushido Toadz",
        url: baseUrl,
        splashImageUrl: sharedImageUrl, // Same mystical scroll image
        splashBackgroundColor: "#001F3F",
      },
    },
  }

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Bushido Toadz</title>
        
        <!-- FIXED: Proper Farcaster Mini App Embed with Mystical Scroll -->
        <meta name="fc:frame" content='${JSON.stringify(miniAppEmbed)}' />
        
        <!-- Open Graph Meta Tags with Mystical Scroll -->
        <meta property="og:title" content="BushidØ Toadz · be bushido, study the lore" />
        <meta property="og:description" content="🌀 be bushido. study the lore. daily riddles, lore, a leaderboard, a game and a vault for the toadgang." />
        <meta property="og:image" content="${sharedImageUrl}" />
        <meta property="og:url" content="${baseUrl}" />
        <meta property="og:type" content="website" />
        
        <!-- Twitter Card Meta Tags with Mystical Scroll -->
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="BushidØ Toadz · be bushido, study the lore" />
        <meta name="twitter:description" content="🌀 be bushido. study the lore. daily riddles, lore, a leaderboard, a game and a vault." />
        <meta name="twitter:image" content="${sharedImageUrl}" />
      </head>
      <body style="font-family: Arial, sans-serif; padding: 20px; background: #001F3F; color: white; text-align: center;">
        <h1>🌀 Bushido Toadz</h1>
        <p>Ancient Toad Wisdom Awaits</p>
        <p>Daily riddles, lore, a leaderboard, a game and a vault</p>
        <a href="${baseUrl}" style="color: #e0b23a; text-decoration: none;">
          → Open Mini App
        </a>
      </body>
    </html>
  `

  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html",
      "Cache-Control": "public, max-age=300", // 5 minute cache
    },
  })
}

export async function POST(request: NextRequest) {
  try {
    const __jb70 = await parseJsonBody(request)
    if (!__jb70.ok) return badJsonResponse()
    const body = __jb70.data

    // Handle Farcaster frame interactions
    const { untrustedData, trustedData } = body
    const buttonIndex = untrustedData?.buttonIndex

    let responseHtml = ""
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
    const sharedImageUrl = `${baseUrl}/toad-scroll-share.jpeg?v=2`

    // Create response embed
    const responseEmbed = {
      version: "next",
      imageUrl: sharedImageUrl, // Use mystical scroll for response too
      button: {
        title: "⛩️ enter the pond",
        action: {
          type: "launch_frame",
          name: "Bushido Toadz",
          url: baseUrl,
          splashImageUrl: sharedImageUrl, // Same mystical scroll image
          splashBackgroundColor: "#001F3F",
        },
      },
    }

    if (buttonIndex === 1) {
      // Open Mini App button pressed - redirect to main app
      responseHtml = `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Opening Bushido Toadz...</title>
            
            <!-- Frame response embed -->
            <meta name="fc:frame" content='${JSON.stringify(responseEmbed)}' />
          </head>
          <body style="font-family: Arial, sans-serif; padding: 20px; background: #001F3F; color: white; text-align: center;">
            <h1>🚀 Opening Bushido Toadz...</h1>
            <p>Launching your mini app experience!</p>
            <p>Ancient toad wisdom awaits...</p>
          </body>
        </html>
      `
    } else {
      // Default response
      const defaultEmbed = {
        version: "next",
        imageUrl: sharedImageUrl, // Use mystical scroll
        button: {
          title: "⛩️ enter the pond",
          action: {
            type: "launch_frame",
            name: "Bushido Toadz",
            url: baseUrl,
            splashImageUrl: sharedImageUrl, // Same mystical scroll image
            splashBackgroundColor: "#001F3F",
          },
        },
      }

      responseHtml = `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Bushido Toadz</title>
            
            <!-- Default frame embed -->
            <meta name="fc:frame" content='${JSON.stringify(defaultEmbed)}' />
          </head>
          <body style="font-family: Arial, sans-serif; padding: 20px; background: #001F3F; color: white; text-align: center;">
            <h1>🌀 Bushido Toadz</h1>
            <p>Ancient Toad Wisdom</p>
            <p>Daily riddles, lore, a leaderboard, a game and a vault</p>
          </body>
        </html>
      `
    }

    return new NextResponse(responseHtml, {
      headers: {
        "Content-Type": "text/html",
        "Cache-Control": "no-cache",
      },
    })
  } catch (error) {
    console.error("Frame API error:", error)

    // Return a valid frame response even on error
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://bushidotoadz.world"
    const sharedImageUrl = `${baseUrl}/toad-scroll-share.jpeg?v=2`
    const errorEmbed = {
      version: "next",
      imageUrl: sharedImageUrl, // Use mystical scroll even for errors
      button: {
        title: "🌀 try again",
        action: {
          type: "launch_frame",
          name: "Bushido Toadz",
          url: baseUrl,
          splashImageUrl: sharedImageUrl, // Same mystical scroll image
          splashBackgroundColor: "#001F3F",
        },
      },
    }

    const errorHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Bushido Toadz - Error</title>
          
          <!-- Error frame embed -->
          <meta name="fc:frame" content='${JSON.stringify(errorEmbed)}' />
        </head>
        <body style="font-family: Arial, sans-serif; padding: 20px; background: #001F3F; color: white; text-align: center;">
          <h1>🚨 Frame Error</h1>
          <p>Something went wrong. Please try again.</p>
          <p>The ancient toads are temporarily unavailable...</p>
        </body>
      </html>
    `

    return new NextResponse(errorHtml, {
      headers: { "Content-Type": "text/html" },
      status: 200, // Return 200 even on error to provide valid frame response
    })
  }
}
