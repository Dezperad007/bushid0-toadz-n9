import { NextResponse } from 'next/server'
import { registerForBuilderCode } from '@/lib/builder-code'
import { isInternalRequest } from '@/lib/internal-auth'

/**
 * Operator-only: register with Base.dev for a Builder Code (one-time setup).
 * Requires the internal secret. Store the returned code in the BUILDER_CODE env var.
 */
export async function POST(request: Request) {
  if (!isInternalRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const walletAddress = process.env.DISTRIBUTION_WALLET_ADDRESS
  if (!walletAddress) {
    return NextResponse.json({ error: 'Not configured' }, { status: 400 })
  }
  const builderCode = await registerForBuilderCode(walletAddress)
  if (!builderCode) {
    return NextResponse.json({ error: 'Registration failed' }, { status: 500 })
  }
  return NextResponse.json({ success: true, builderCode })
}

export async function GET(request: Request) {
  if (!isInternalRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return NextResponse.json({ registered: !!process.env.BUILDER_CODE })
}
