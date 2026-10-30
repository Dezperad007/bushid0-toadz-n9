import { parseJsonBody, badJsonResponse } from "@/lib/json-body"
import { type NextRequest, NextResponse } from "next/server"

interface WalletCapability {
  name: string
  available: boolean
  description: string
}

interface PlatformInfo {
  isFarcaster: boolean
  isCoinbase: boolean
  isMobile: boolean
  isDesktop: boolean
  userAgent: string
  capabilities: WalletCapability[]
}

export async function POST(request: NextRequest) {
  try {
    const __jb19 = await parseJsonBody(request)
    if (!__jb19.ok) return badJsonResponse()
    const { userAgent, platform, capabilities } = __jb19.data


    // Detect platform
    const platformInfo = analyzePlatform(userAgent)

    // Determine available capabilities
    const walletCapabilities = determineCapabilities(platformInfo, capabilities)

    // Generate integration recommendations
    const recommendations = generateRecommendations(platformInfo, walletCapabilities)

    const response = {
      success: true,
      platform: platformInfo,
      capabilities: walletCapabilities,
      recommendations,
      integrationScore: calculateIntegrationScore(walletCapabilities),
      timestamp: new Date().toISOString(),
    }

    return NextResponse.json(response)
  } catch (error) {
    console.error("💥 Wallet integration API error:", error)

    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : "Failed to analyze wallet integration",
      platform: {
        isFarcaster: false,
        isCoinbase: false,
        isMobile: false,
        isDesktop: true,
        userAgent: "unknown",
        capabilities: [],
      },
      capabilities: [],
      recommendations: ["Use fallback wallet connection"],
      integrationScore: 0,
    })
  }
}

function analyzePlatform(userAgent: string): PlatformInfo {
  const ua = userAgent.toLowerCase()

  return {
    isFarcaster: ua.includes("farcaster") || ua.includes("warpcast"),
    isCoinbase: ua.includes("coinbase"),
    isMobile: /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/.test(ua),
    isDesktop: !/android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/.test(ua),
    userAgent,
    capabilities: [],
  }
}

function determineCapabilities(platform: PlatformInfo, sdkCapabilities: string[] = []): WalletCapability[] {
  const capabilities: WalletCapability[] = []

  // Wallet connection capabilities
  capabilities.push({
    name: "wallet.connect",
    available: platform.isCoinbase || platform.isFarcaster || platform.isDesktop,
    description: "Connect to wallet",
  })

  // Network switching
  capabilities.push({
    name: "wallet.switchNetwork",
    available: platform.isCoinbase || platform.isDesktop,
    description: "Switch to Base network",
  })

  // Token balance reading
  capabilities.push({
    name: "wallet.readBalance",
    available: true,
    description: "Read token balances",
  })

  // Transaction signing
  capabilities.push({
    name: "wallet.signTransaction",
    available: platform.isCoinbase || platform.isFarcaster || platform.isDesktop,
    description: "Sign transactions",
  })

  // Farcaster-specific capabilities
  if (platform.isFarcaster) {
    capabilities.push({
      name: "farcaster.composeCast",
      available: sdkCapabilities.includes("actions.composeCast"),
      description: "Compose Farcaster cast",
    })

    capabilities.push({
      name: "farcaster.haptics",
      available: sdkCapabilities.includes("haptics.impactOccurred"),
      description: "Haptic feedback",
    })
  }

  // Coinbase-specific capabilities
  if (platform.isCoinbase) {
    capabilities.push({
      name: "coinbase.nativeIntegration",
      available: true,
      description: "Native Coinbase Wallet integration",
    })

    capabilities.push({
      name: "coinbase.deepLinking",
      available: platform.isMobile,
      description: "Deep linking to Coinbase Wallet",
    })
  }

  // Mobile capabilities
  if (platform.isMobile) {
    capabilities.push({
      name: "mobile.share",
      available: true,
      description: "Native mobile sharing",
    })

    capabilities.push({
      name: "mobile.clipboard",
      available: true,
      description: "Clipboard access",
    })
  }

  return capabilities
}

function generateRecommendations(platform: PlatformInfo, capabilities: WalletCapability[]): string[] {
  const recommendations: string[] = []

  if (platform.isCoinbase) {
    recommendations.push("Use Coinbase Wallet as primary connection method")
    recommendations.push("Enable native Coinbase features for best experience")
  }

  if (platform.isFarcaster) {
    recommendations.push("Integrate Farcaster SDK for enhanced social features")
    recommendations.push("Use compose cast functionality for sharing")
  }

  if (platform.isMobile) {
    recommendations.push("Optimize for mobile touch interactions")
    recommendations.push("Use native mobile sharing when available")
  }

  const availableCapabilities = capabilities.filter((c) => c.available).length
  const totalCapabilities = capabilities.length

  if (availableCapabilities / totalCapabilities > 0.8) {
    recommendations.push("Full feature set available - enable all capabilities")
  } else if (availableCapabilities / totalCapabilities > 0.5) {
    recommendations.push("Most features available - provide fallbacks for missing capabilities")
  } else {
    recommendations.push("Limited capabilities - focus on core wallet functionality")
  }

  return recommendations
}

function calculateIntegrationScore(capabilities: WalletCapability[]): number {
  const availableCapabilities = capabilities.filter((c) => c.available).length
  const totalCapabilities = capabilities.length

  if (totalCapabilities === 0) return 0

  return Math.round((availableCapabilities / totalCapabilities) * 100)
}

export async function GET() {
  // Handle GET requests with basic platform info
  return NextResponse.json({
    success: true,
    message: "Wallet integration analysis endpoint",
    supportedPlatforms: ["Coinbase Wallet", "Farcaster", "Desktop Browsers", "Mobile Browsers"],
    capabilities: [
      "Wallet connection",
      "Network switching",
      "Balance reading",
      "Transaction signing",
      "Social features",
      "Mobile optimization",
    ],
  })
}
