import { NextResponse } from 'next/server'

export async function GET() {
  const recipientAddress = process.env.PAYMENT_RECIPIENT_ADDRESS

  if (!recipientAddress) {
    console.error('[v0] PAYMENT_RECIPIENT_ADDRESS not configured')
    return NextResponse.json(
      { error: 'Payment configuration not set up' },
      { status: 500 }
    )
  }

  return NextResponse.json({
    priceInUsdc: 2,
    priceInBaseUnits: 2000000,
    feePercentage: 3,
    usdcAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    usdcDecimals: 6,
    chainId: 8453,
    durationDays: 30,
    recipientAddress: recipientAddress,
  })
}
