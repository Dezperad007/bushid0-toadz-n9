import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { LORE_HANDLES } from '@/lib/lore-x'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const X = 'https://api.x.com/2'

async function x<T>(path: string, token: string): Promise<T> {
  const r = await fetch(`${X}${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
  if (!r.ok) throw new Error(`x_api_${r.status}`)
  return r.json() as Promise<T>
}

export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const token = process.env.X_BEARER_TOKEN
  if (!token) return NextResponse.json({ error: 'X_BEARER_TOKEN not configured' }, { status: 503 })
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  const out: Record<string, number | string> = {}
  for (const handle of LORE_HANDLES) {
    try {
      const u = await x<{ data?: { id: string } }>(`/users/by/username/${handle}`, token)
      if (!u.data) { out[handle] = 'not_found'; continue }
      const { data: last } = await db.from('lore_posts').select('post_id').eq('handle', handle)
        .order('posted_at', { ascending: false }).limit(1).maybeSingle()
      const qs = new URLSearchParams({ max_results: '20', exclude: 'retweets,replies', 'tweet.fields': 'created_at,note_tweet' })
      if (last?.post_id) qs.set('since_id', last.post_id)
      const t = await x<{ data?: { id: string; text: string; created_at: string; note_tweet?: { text: string } }[] }>(
        `/users/${u.data.id}/tweets?${qs}`, token)
      const rows = (t.data ?? []).map((p) => ({
        handle, post_id: p.id, text: p.note_tweet?.text ?? p.text,
        url: `https://x.com/${handle}/status/${p.id}`, posted_at: p.created_at,
      }))
      if (rows.length) {
        const { error } = await db.from('lore_posts').upsert(rows, { onConflict: 'post_id', ignoreDuplicates: true })
        if (error) throw error
      }
      out[handle] = rows.length
    } catch (e) {
      out[handle] = e instanceof Error ? e.message : 'error'
    }
  }
  return NextResponse.json({ ok: true, inserted: out })
}
