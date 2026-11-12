import { supabase } from "@/lib/database"
import {
  TOBYWORLD_NFT_COLLECTIONS,
  SELECTOR,
  decodeString,
  encodeUint,
  ethCallBatch,
  fetchTokenMetadata,
  ipfsToHttp,
  mapWithConcurrency,
  normalizeTraits,
  type CollectionHoldings,
  type NftCollectionKey,
  type NftRarity,
  type NftTrait,
} from "@/lib/tobyworld-nfts"

/**
 * Collection-wide rarity for the ERC-721 collections.
 *
 * The index lives in Supabase (nft_token_index / nft_index_runs) and is built
 * incrementally: each call to runIndexBatch() works for a fixed time budget,
 * writes what it finished, and reports progress, so the client can keep poking
 * it until the run completes without any single request running long.
 *
 * Scoring follows OpenRarity, the open standard OpenSea displays: every trait
 * type in the collection contributes -log2(p) where p is the share of revealed
 * tokens with that exact value (tokens missing a type count as "None"), the
 * sum is normalised by the collection's total entropy, and ties share a rank.
 */

/**
 * PostgREST silently caps any select at 1,000 rows, so whole-collection reads
 * must page or the ranking quietly drops everything past the first thousand.
 */
const PAGE = 1000
async function selectAllTokens<T>(collection: NftCollectionKey, columns: string): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("nft_token_index")
      .select(columns)
      .eq("collection", collection)
      .order("token_num", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as unknown as T[]
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

export const RARITY_COLLECTIONS: NftCollectionKey[] = ["DEEDS", "LORE"]

// Deed reveals change tokenURI on-chain, so a finished index is re-checked
// for new mints and flipped URIs once it's older than this.
const REINDEX_AFTER_MS = 6 * 60 * 60 * 1000

/** Ids probed per round (20 RPC batches of 10 in flight). */
const DISCOVERY_CHUNK = 200
const DISCOVERY_MAX_ID = 20_000
/**
 * Consecutive empty chunks tolerated before discovery stops. Collections can
 * have permanent holes (allocation ranges that expired unminted), so a single
 * empty chunk must not end the scan.
 */
const DISCOVERY_EMPTY_CHUNK_LIMIT = 10

/**
 * Id ranges that are known to be minted, from each collection's published
 * supply schedule. Discovery scans these first so a hole between allocations
 * never hides the ranges after it, then keeps probing past the last one to
 * catch anything new.
 *
 * Deeds: community forge 1-1369 (closed; 1370-2500 expired and can never
 * mint), treasury 2501-3500, AMM reserve 3501-4000. Canonical supply 2,869.
 */
const KNOWN_ID_RANGES: Partial<Record<NftCollectionKey, [number, number][]>> = {
  DEEDS: [
    [1, 1369],
    [2501, 4000],
  ],
}

export type TraitStats = Record<string, Record<string, { count: number; pct: number }>>

export interface IndexRun {
  collection: NftCollectionKey
  status: "idle" | "running" | "complete" | "error"
  totalSupply: number
  indexedCount: number
  revealedCount: number
  traitStats: TraitStats
  error: string | null
  startedAt: string | null
  updatedAt: string
  completedAt: string | null
}

interface RunRow {
  collection: string
  status: IndexRun["status"]
  total_supply: number
  indexed_count: number
  revealed_count: number
  trait_stats: TraitStats
  error: string | null
  started_at: string | null
  updated_at: string
  completed_at: string | null
}

function rowToRun(row: RunRow): IndexRun {
  return {
    collection: row.collection as NftCollectionKey,
    status: row.status,
    totalSupply: row.total_supply,
    indexedCount: row.indexed_count,
    revealedCount: row.revealed_count,
    traitStats: row.trait_stats ?? {},
    error: row.error,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  }
}

export async function getIndexRun(collection: NftCollectionKey): Promise<IndexRun | null> {
  const { data, error } = await supabase.from("nft_index_runs").select("*").eq("collection", collection).maybeSingle()
  if (error) throw error
  return data ? rowToRun(data as RunRow) : null
}

// ---------------------------------------------------------------------------
// Lookup (used by the holdings API)
// ---------------------------------------------------------------------------

export interface RarityHit {
  rarity: NftRarity | null
  traitStats: TraitStats
}

/**
 * Rank/tier for specific tokens plus the collection's trait frequency table.
 * Returns an empty map when the collection hasn't been indexed.
 */
export async function lookupRarity(collection: NftCollectionKey, tokenIds: string[]): Promise<Map<string, RarityHit>> {
  const out = new Map<string, RarityHit>()
  if (tokenIds.length === 0) return out

  const run = await getIndexRun(collection)
  if (!run || run.revealedCount === 0) return out

  const { data, error } = await supabase
    .from("nft_token_index")
    .select("token_id, rarity_score, rarity_rank, revealed")
    .eq("collection", collection)
    .in("token_id", tokenIds)
  if (error) throw error

  for (const row of data ?? []) {
    const hasRank = row.revealed && row.rarity_rank != null && row.rarity_score != null
    out.set(String(row.token_id), {
      rarity: hasRank
        ? {
            score: Number(row.rarity_score),
            rank: Number(row.rarity_rank),
            outOf: run.revealedCount,
          }
        : null,
      traitStats: run.traitStats,
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// Indexer
// ---------------------------------------------------------------------------

async function upsertRun(collection: NftCollectionKey, patch: Partial<RunRow>) {
  const { error } = await supabase
    .from("nft_index_runs")
    .upsert({ collection, ...patch, updated_at: new Date().toISOString() }, { onConflict: "collection" })
  if (error) throw error
}

/** Read tokenURI for a range of ids; a revert (null) means the id isn't minted. */
async function probeTokenUris(address: string, from: number, to: number): Promise<Map<number, string>> {
  const ids = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const results = await ethCallBatch(
    ids.map((id) => ({ to: address, data: `${SELECTOR.tokenURI}${encodeUint(id)}` })),
  )
  const found = new Map<number, string>()
  ids.forEach((id, i) => {
    const uri = decodeString(results[i])
    if (uri) found.set(id, uri)
  })
  return found
}

/**
 * Find every minted token id. Known allocation ranges are scanned first, then
 * discovery keeps walking upward past them until it has seen a long run of
 * empty chunks. Records every minted token's current URI; tokens whose URI
 * changed since the last run (a reveal) get their metadata cleared so they're
 * re-hydrated.
 */
async function discoverTokens(
  collection: NftCollectionKey,
  deadline: number,
  options: { scanTail: boolean },
): Promise<number> {
  const meta = TOBYWORLD_NFT_COLLECTIONS[collection]

  const existingRows = await selectAllTokens<{ token_id: string; token_uri: string | null }>(
    collection,
    "token_id, token_uri",
  )
  const existing = new Map(existingRows.map((r) => [String(r.token_id), r.token_uri]))

  async function scanChunk(from: number, to: number): Promise<number> {
    const found = await probeTokenUris(meta.address, from, to)

    const rows: Record<string, unknown>[] = []
    for (const [id, uri] of found) {
      const key = String(id)
      if (existing.get(key) === uri) continue
      // New token, or its URI flipped (reveal): store the URI and clear stale metadata.
      rows.push({
        collection,
        token_id: key,
        token_num: id,
        token_uri: uri,
        name: null,
        image: null,
        animation_url: null,
        traits: [],
        revealed: false,
        rarity_score: null,
        rarity_rank: null,
      })
    }
    if (rows.length > 0) {
      const { error: upsertError } = await supabase
        .from("nft_token_index")
        .upsert(rows, { onConflict: "collection,token_id" })
      if (upsertError) throw upsertError
    }
    return found.size
  }

  // Known ranges are expected to be fully minted, so a chunk whose every id is
  // already indexed can be skipped. This makes discovery resumable: a pass cut
  // off by the deadline picks up where it left off on the next call.
  const known = KNOWN_ID_RANGES[collection] ?? []
  for (const [start, end] of known) {
    for (let from = start; from <= end && Date.now() < deadline; from += DISCOVERY_CHUNK) {
      const to = Math.min(from + DISCOVERY_CHUNK - 1, end)
      let complete = true
      for (let id = from; id <= to; id++) {
        if (!existing.has(String(id))) {
          complete = false
          break
        }
      }
      if (!complete) await scanChunk(from, to)
    }
  }

  // Continue past the last known range (or from 1) to pick up anything unlisted.
  if (options.scanTail) {
    let from = known.length > 0 ? known[known.length - 1][1] + 1 : 1
    let emptyStreak = 0
    while (from <= DISCOVERY_MAX_ID && Date.now() < deadline) {
      const to = from + DISCOVERY_CHUNK - 1
      const count = await scanChunk(from, to)
      emptyStreak = count === 0 ? emptyStreak + 1 : 0
      if (emptyStreak >= DISCOVERY_EMPTY_CHUNK_LIMIT) break
      from = to + 1
    }
  }

  const { count, error } = await supabase
    .from("nft_token_index")
    .select("token_id", { count: "exact", head: true })
    .eq("collection", collection)
  if (error) throw error
  return count ?? existing.size
}

/** A token counts as revealed once it publishes at least one trait. */
function isRevealed(traits: NftTrait[], name: string | null): boolean {
  if (traits.length > 0) return true
  return Boolean(name) && !/sealed|unrevealed|hidden/i.test(name ?? "")
}

/** Hydrate metadata for tokens that don't have it yet, until the time budget runs out. */
async function hydratePending(collection: NftCollectionKey, deadline: number): Promise<number> {
  let done = 0
  while (Date.now() < deadline) {
    const { data: pending, error } = await supabase
      .from("nft_token_index")
      .select("token_id, token_uri")
      .eq("collection", collection)
      .is("name", null)
      .order("token_num", { ascending: true })
      .limit(60)
    if (error) throw error
    if (!pending || pending.length === 0) break

    const hydrated = await mapWithConcurrency(pending, 10, async (row) => {
      const uri = row.token_uri as string | null
      const meta = uri ? await fetchTokenMetadata(uri) : null
      const traits = normalizeTraits(meta?.attributes)
      const name = meta?.name ? String(meta.name) : `${TOBYWORLD_NFT_COLLECTIONS[collection].shortName} #${row.token_id}`
      return {
        collection,
        token_id: String(row.token_id),
        token_uri: uri,
        // Metadata that failed to load keeps name=null so a later pass retries it.
        name: meta ? name : null,
        image: ipfsToHttp(meta?.image),
        animation_url: ipfsToHttp(meta?.animation_url),
        traits,
        revealed: meta ? isRevealed(traits, name) : false,
        indexed_at: new Date().toISOString(),
      }
    })

    const resolved = hydrated.filter((h) => h.name !== null)
    if (resolved.length > 0) {
      const { error: upsertError } = await supabase
        .from("nft_token_index")
        .upsert(resolved, { onConflict: "collection,token_id" })
      if (upsertError) throw upsertError
    }
    done += resolved.length
    // Every token in this page failed; back off instead of spinning on the gateways.
    if (resolved.length === 0) break
  }
  return done
}

/**
 * Compute trait frequencies, OpenRarity scores, and ranks across all revealed
 * tokens, then persist.
 *
 * OpenRarity (github.com/OpenRarity) is what OpenSea shows as "Rarity rank":
 *   - every trait type seen anywhere in the collection counts for every token;
 *     a token lacking a type has the value "None" for it
 *   - a token's information content is Σ -log2(p) over its trait values, where
 *     p = tokens with that value / revealed total
 *   - scores are divided by the collection entropy (Σ over all values of
 *     -p·log2 p) so they're comparable across collections
 *   - higher score = rarer; equal scores share a rank
 */
async function finalizeRanks(collection: NftCollectionKey) {
  const rows = await selectAllTokens<{ token_id: string; traits: NftTrait[]; revealed: boolean }>(
    collection,
    "token_id, traits, revealed",
  )
  const revealed = rows.filter((r) => r.revealed && Array.isArray(r.traits) && r.traits.length > 0)
  const revealedTotal = revealed.length

  const NONE = "None"
  const counts: Record<string, Record<string, number>> = {}
  for (const r of revealed) {
    for (const t of r.traits) {
      counts[t.traitType] ??= {}
      counts[t.traitType][t.value] = (counts[t.traitType][t.value] ?? 0) + 1
    }
  }
  const allTypes = Object.keys(counts)
  for (const type of allTypes) {
    const missing = revealed.filter((r) => !r.traits.some((t) => t.traitType === type)).length
    if (missing > 0) counts[type][NONE] = (counts[type][NONE] ?? 0) + missing
  }

  const traitStats: TraitStats = {}
  for (const [type, values] of Object.entries(counts)) {
    traitStats[type] = {}
    for (const [value, count] of Object.entries(values)) {
      traitStats[type][value] = { count, pct: revealedTotal ? Math.round((count / revealedTotal) * 1000) / 10 : 0 }
    }
  }

  let collectionEntropy = 0
  for (const values of Object.values(counts)) {
    for (const count of Object.values(values)) {
      const p = count / revealedTotal
      collectionEntropy += -p * Math.log2(p)
    }
  }
  const normaliser = collectionEntropy > 0 ? collectionEntropy : 1

  const scored = revealed.map((r) => {
    let informationContent = 0
    for (const type of allTypes) {
      const t = r.traits.find((x) => x.traitType === type)
      const count = counts[type][t ? t.value : NONE]
      informationContent += -Math.log2(count / revealedTotal)
    }
    return { token_id: r.token_id, score: informationContent / normaliser }
  })
  scored.sort((a, b) => b.score - a.score || Number(a.token_id) - Number(b.token_id))

  // Dense ranks with ties: two tokens with identical scores get the same rank
  // and the next distinct score continues from the running position.
  let rank = 0
  let previous = Number.NaN
  const updates = scored.map((s, i) => {
    const rounded = Math.round(s.score * 1e6) / 1e6
    if (rounded !== previous) {
      rank = i + 1
      previous = rounded
    }
    return {
      collection,
      token_id: s.token_id,
      rarity_score: Math.round(s.score * 10_000) / 10_000,
      rarity_rank: rank,
    }
  })
  for (let i = 0; i < updates.length; i += 500) {
    const { error: upsertError } = await supabase
      .from("nft_token_index")
      .upsert(updates.slice(i, i + 500), { onConflict: "collection,token_id" })
    if (upsertError) throw upsertError
  }

  await upsertRun(collection, {
    status: "complete",
    total_supply: rows.length,
    indexed_count: rows.length,
    revealed_count: revealedTotal,
    trait_stats: traitStats,
    error: null,
    completed_at: new Date().toISOString(),
  })
}

/**
 * Advance the index for one collection within `budgetMs`. Safe to call
 * repeatedly; each call picks up where the last one stopped.
 */
export async function runIndexBatch(
  collection: NftCollectionKey,
  budgetMs = 30_000,
  options: { force?: boolean } = {},
): Promise<IndexRun> {
  if (!RARITY_COLLECTIONS.includes(collection)) throw new Error(`No rarity index for ${collection}`)
  const deadline = Date.now() + budgetMs

  try {
    const run = await getIndexRun(collection)
    const stale =
      options.force ||
      !run ||
      run.status === "idle" ||
      run.status === "error" ||
      (run.status === "complete" && Date.now() - new Date(run.updatedAt).getTime() > REINDEX_AFTER_MS)

    if (stale) {
      await upsertRun(collection, { status: "running", started_at: new Date().toISOString(), error: null })
      const total = await discoverTokens(collection, deadline, { scanTail: true })
      await upsertRun(collection, { total_supply: total })
    } else if (run.status === "complete") {
      return run
    } else {
      // Mid-run: finish any known ranges an earlier pass didn't reach. Chunks
      // already indexed are skipped, so this is cheap once discovery is done.
      const total = await discoverTokens(collection, deadline, { scanTail: false })
      await upsertRun(collection, { total_supply: total })
    }

    await hydratePending(collection, deadline)

    const { count: pendingCount, error } = await supabase
      .from("nft_token_index")
      .select("token_id", { count: "exact", head: true })
      .eq("collection", collection)
      .is("name", null)
    if (error) throw error

    if ((pendingCount ?? 0) === 0) {
      await finalizeRanks(collection)
    } else {
      const { count: total } = await supabase
        .from("nft_token_index")
        .select("token_id", { count: "exact", head: true })
        .eq("collection", collection)
      await upsertRun(collection, {
        status: "running",
        total_supply: total ?? 0,
        indexed_count: (total ?? 0) - (pendingCount ?? 0),
      })
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`[v0] rarity index failed for ${collection}:`, error)
    await upsertRun(collection, { status: "error", error: message })
  }

  return (await getIndexRun(collection)) as IndexRun
}

/**
 * Decorate ERC-721 holdings with rank/tier and per-trait frequencies from the
 * Supabase rarity index. Skipped silently when the index hasn't been built yet.
 */
export async function attachRarity(grouped: CollectionHoldings[]) {
  await Promise.all(
    grouped
      .filter((g) => g.collection.standard === "ERC-721" && g.items.length > 0)
      .map(async (g) => {
        try {
          const enriched = await lookupRarity(
            g.collection.key,
            g.items.map((i) => i.tokenId),
          )
          for (const item of g.items) {
            const hit = enriched.get(item.tokenId)
            if (!hit) continue
            item.rarity = hit.rarity
            item.traits = item.traits.map((t) => {
              const stat = hit.traitStats[t.traitType]?.[t.value]
              return stat ? { ...t, count: stat.count, pct: stat.pct } : t
            })
          }
        } catch (error) {
          console.error(`[v0] rarity lookup failed for ${g.collection.key}:`, error)
        }
      }),
  )
}
