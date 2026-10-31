import { createClient } from '@supabase/supabase-js'

export const LORE_HANDLES = ['toadgod1017', 'Sat0ai', 'ahushbeforedawn'] as const

function admin() {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  })
}

/** Keyword search over stored posts. Returns only real stored posts with source links. */
export async function searchLorePosts(query: string, limit = 5) {
  const q = query.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim()
  if (!q) return []
  const { data, error } = await admin()
    .from('lore_posts')
    .select('handle,text,url,posted_at')
    .textSearch('tsv', q.split(/\s+/).slice(0, 8).join(' | '), { config: 'english' })
    .order('posted_at', { ascending: false })
    .limit(Math.min(limit, 10))
  if (error) throw error
  return data ?? []
}
