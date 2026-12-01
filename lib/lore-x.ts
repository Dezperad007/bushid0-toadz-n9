import { createClient } from '@supabase/supabase-js'
import { rankPosts, decodeEntities, type StoredPost } from './lore-canon'

export const LORE_HANDLES = ['toadgod1017', 'sat0ai', 'ahushbeforedawn'] as const

type LorePost = StoredPost & { id: number; url: string; media: string[] }

let cache: { at: number; posts: LorePost[] } | null = null
const TTL = 10 * 60 * 1000

async function loadAll(): Promise<LorePost[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.posts
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  const { data, error } = await db
    .from('lore_posts')
    .select('id,handle,post_id,text,url,posted_at,media')
    .order('posted_at', { ascending: false })
    .limit(2000)
  if (error) throw error
  const posts = ((data ?? []) as LorePost[]).map((p) => ({ ...p, text: decodeEntities(p.text) }))
  cache = { at: Date.now(), posts }
  return posts
}

/** Keyword search over the stored corpus (with emoji/synonym expansion). Returns only real stored posts. */
export async function searchLorePosts(query: string, limit = 5, handle?: string | null) {
  const posts = await loadAll()
  return { total: posts.length, posts: rankPosts(posts, query, limit, handle) }
}
