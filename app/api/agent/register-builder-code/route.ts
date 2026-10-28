import { NextResponse } from 'next/server'
import { registerForBuilderCode } from '@/lib/builder-code'

/**
 * Register the Toad Agent with Base.dev to get a Builder Code
 * 
 * This should be called once during initial setup.
 * The returned builder code should be stored in BUILDER_CODE env var.
 * 
 * POST /api/agent/register-builder-code
 */
export async function POST() {
  const walletAddress = process.env.DISTRIBUTION_WALLET_ADDRESS
  
  if (!walletAddress) {
    return NextResponse.json({
      error: 'DISTRIBUTION_WALLET_ADDRESS not configured',
      message: 'Set the DISTRIBUTION_WALLET_ADDRESS environment variable first',
    }, { status: 400 })
  }

  const builderCode = await registerForBuilderCode(walletAddress)
  
  if (!builderCode) {
    return NextResponse.json({
      error: 'Registration failed',
      message: 'Could not register with Base.dev. Try again later.',
    }, { status: 500 })
  }

  return NextResponse.json({
    success: true,
    builderCode,
    walletAddress,
    message: `Builder code registered! Add BUILDER_CODE=${builderCode} to your environment variables.`,
    nextSteps: [
      `1. Add BUILDER_CODE=${builderCode} to your Vercel environment variables`,
      '2. Redeploy your application',
      '3. All future token distributions will include ERC-8021 attribution',
      '4. View analytics at https://base.dev',
    ],
  })
}

export async function GET() {
  const walletAddress = process.env.DISTRIBUTION_WALLET_ADDRESS
  const builderCode = process.env.BUILDER_CODE
  
  return NextResponse.json({
    registered: !!builderCode,
    builderCode: builderCode || null,
    walletAddress: walletAddress || null,
    attributionEnabled: !!builderCode,
    registerUrl: '/api/agent/register-builder-code (POST)',
  })
}
