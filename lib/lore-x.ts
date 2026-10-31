import { createClient } from '@supabase/supabase-js'

export const LORE_HANDLES = ['toadgod1017', 'sat0ai', 'ahushbeforedawn'] as const

type LorePost = { handle: string; post_id: string; text: string; url: string; posted_at: string; media: string[] }

let cache: { at: number; posts: LorePost[] } | null = null
const TTL = 10 * 60 * 1000

async function loadAll(): Promise<LorePost[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.posts
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  const { data, error } = await db
    .from('lore_posts')
    .select('handle,post_id,text,url,posted_at,media')
    .order('posted_at', { ascending: false })
    .limit(2000)
  if (error) throw error
  cache = { at: Date.now(), posts: (data ?? []) as LorePost[] }
  return cache.posts
}

const STOP = new Set('the a an and or of to in on for is are was be it this that what has have said say about from by with me tell did does do any lore toad toadgod sat0 sat0ai hush ahushbeforedawn post posts x tweet tweets'.split(' '))
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '')

/** Keyword search over the stored corpus with simple ranking. Returns only real stored posts. */
export async function searchLorePosts(query: string, limit = 5, handle?: string | null) {
  const posts = await loadAll()
  const terms = [...new Set(query.toLowerCase().replace(/[^\p{L}\p{N}$\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).map(stem))]
  const pool = handle ? posts.filter((p) => p.handle.toLowerCase() === handle.toLowerCase().replace(/^@/, '')) : posts
  if (!terms.length) return { total: posts.length, posts: pool.slice(0, limit) }
  const scored = pool
    .map((p) => {
      const t = p.text.toLowerCase()
      const words = t.split(/[^\p{L}\p{N}$]+/u).map(stem)
      let score = 0
      for (const term of terms) {
        const hits = words.filter((w) => w === term || (term.length > 3 && w.startsWith(term))).length
        if (hits) score += 2 + Math.min(hits, 3)
        else if (t.includes(term)) score += 1
      }
      if (score && terms.length > 1 && t.includes(terms.join(' '))) score += 3
      return { p, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.p.posted_at.localeCompare(a.p.posted_at))
  return { total: posts.length, posts: scored.slice(0, Math.min(limit, 10)).map((x) => x.p) }
}
