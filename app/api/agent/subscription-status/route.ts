import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.SUPABASE_URL!
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!
const supabase = createClient(supabaseUrl, supabaseKey)

export async function GET(request: NextRequest) {
  try {
    const walletAddress = request.nextUrl.searchParams.get('wallet')

    if (!walletAddress) {
      return NextResponse.json({ error: 'Wallet address required' }, { status: 400 })
    }

    // Use maybeSingle() instead of single(): single() returns an HTTP 406 + PGRST116
    // error whenever there are 0 rows, which fires on EVERY page load for any visitor
    // without an active subscription (the common case). maybeSingle() returns
    // { data: null } with no error for 0 rows, keeping logs/metrics clean.
    const { data, error } = await supabase
      .from('agent_subscriptions')
      .select('*')
      .eq('wallet_address', walletAddress.toLowerCase())
      .eq('status', 'active')
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error) {
      console.error('[v0] Subscription check error:', error)
      return NextResponse.json({ error: 'Failed to check subscription' }, { status: 500 })
    }

    if (!data) {
      // No active subscription found (not an error — just no row)
      return NextResponse.json({
        hasSubscription: false,
        message: 'No active subscription. Subscribe to unlock toad agent∅07.',
      })
    }

    const now = new Date()
    const expiryDate = new Date(data.expires_at)
    const daysRemaining = Math.ceil((expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))

    return NextResponse.json({
      hasSubscription: true,
      subscription: data,
      daysRemaining,
      message: `Active subscription - ${daysRemaining} days remaining`,
    })
  } catch (error) {
    console.error('[v0] Subscription status check error:', error)
    return NextResponse.json({ error: 'Failed to check subscription' }, { status: 500 })
  }
}
