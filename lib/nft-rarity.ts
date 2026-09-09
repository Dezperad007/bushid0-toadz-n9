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
  type NftCollectionKey,
  type NftRarity,
  type NftTrait,
  type RarityTier,
} from "@/lib/tobyworld-nfts"

/**
 * Collection-wide rarity for the ERC-721 collections.
 *
 * The index lives in Supabase (nft_token_index / nft_index_runs) and is built
 * incrementally: each call to runIndexBatch() works for a fixed time budget,
 * writes what it finished, and reports progress, so the client can keep poking
 * it until the run completes without any single request running long.
 *
 * Score = sum over traits of (revealedTotal / countWithSameValue). A token
 * whose every trait is common scores near the trait count; one with a 1-of-1
 * trait scores in the thousands. Rank 1 is the highest score.
 */

export const RARITY_COLLECTIONS: NftCollectionKey[] = ["DEEDS", "LORE"]

// Deed reveals change tokenURI on-chain, so a finished index is re-checked
// for new mints and flipped URIs once it's older than this.
const REINDEX_AFTER_MS = 6 * 60 * 60 * 1000

/** Ids probed per round (20 RPC batches of 10 in flight). A fully empty round ends discovery. */
const DISCOVERY_CHUNK = 200
const DISCOVERY_MAX_ID = 20_000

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

export function tierForRank(rank: number, outOf: number): RarityTier {
  const pct = rank / Math.max(1, outOf)
  if (pct <= 0.01) return "Mythic"
  if (pct <= 0.05) return "Legendary"
  if (pct <= 0.15) return "Epic"
  if (pct <= 0.35) return "Rare"
  return "Common"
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
            tier: tierForRank(Number(row.rarity_rank), run.revealedCount),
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
 * Walk token ids upward in chunks until a whole chunk comes back unminted.
 * Records every minted token's current URI; tokens whose URI changed since the
 * last run (a reveal) get their metadata cleared so they're re-hydrated.
 */
async function discoverTokens(collection: NftCollectionKey, deadline: number): Promise<number> {
  const meta = TOBYWORLD_NFT_COLLECTIONS[collection]

  const { data: existingRows, error } = await supabase
    .from("nft_token_index")
    .select("token_id, token_uri")
    .eq("collection", collection)
  if (error) throw error
  const existing = new Map((existingRows ?? []).map((r) => [String(r.token_id), r.token_uri as string | null]))

  let from = 1
  let total = 0
  while (from <= DISCOVERY_MAX_ID && Date.now() < deadline) {
    const to = from + DISCOVERY_CHUNK - 1
    const found = await probeTokenUris(meta.address, from, to)
    if (found.size === 0) break
    total += found.size

    const rows: Record<string, unknown>[] = []
    for (const [id, uri] of found) {
      const key = String(id)
      const prior = existing.get(key)
      if (prior === uri) continue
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
    from = to + 1
  }
  return total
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

/** Compute trait frequencies, scores, and ranks across all revealed tokens, then persist. */
async function finalizeRanks(collection: NftCollectionKey) {
  const { data, error } = await supabase
    .from("nft_token_index")
    .select("token_id, traits, revealed")
    .eq("collection", collection)
  if (error) throw error

  const rows = (data ?? []) as { token_id: string; traits: NftTrait[]; revealed: boolean }[]
  const revealed = rows.filter((r) => r.revealed && Array.isArray(r.traits) && r.traits.length > 0)
  const revealedTotal = revealed.length

  const counts: Record<string, Record<string, number>> = {}
  for (const r of revealed) {
    for (const t of r.traits) {
      counts[t.traitType] ??= {}
      counts[t.traitType][t.value] = (counts[t.traitType][t.value] ?? 0) + 1
    }
  }

  const traitStats: TraitStats = {}
  for (const [type, values] of Object.entries(counts)) {
    traitStats[type] = {}
    for (const [value, count] of Object.entries(values)) {
      traitStats[type][value] = { count, pct: revealedTotal ? Math.round((count / revealedTotal) * 1000) / 10 : 0 }
    }
  }

  // Tokens missing a trait type others have are implicitly "None" for that type,
  // which is itself a (possibly rare) property.
  const allTypes = Object.keys(counts)
  const noneCounts: Record<string, number> = {}
  for (const type of allTypes) {
    noneCounts[type] = revealed.filter((r) => !r.traits.some((t) => t.traitType === type)).length
  }

  const scored = revealed.map((r) => {
    let score = 0
    for (const type of allTypes) {
      const t = r.traits.find((x) => x.traitType === type)
      const count = t ? counts[type][t.value] : noneCounts[type]
      if (count > 0) score += revealedTotal / count
    }
    return { token_id: r.token_id, score }
  })
  scored.sort((a, b) => b.score - a.score || Number(a.token_id) - Number(b.token_id))

  const updates = scored.map((s, i) => ({
    collection,
    token_id: s.token_id,
    rarity_score: Math.round(s.score * 100) / 100,
    rarity_rank: i + 1,
  }))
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
export async function runIndexBatch(collection: NftCollectionKey, budgetMs = 30_000): Promise<IndexRun> {
  if (!RARITY_COLLECTIONS.includes(collection)) throw new Error(`No rarity index for ${collection}`)
  const deadline = Date.now() + budgetMs

  try {
    const run = await getIndexRun(collection)
    const stale =
      !run ||
      run.status === "idle" ||
      run.status === "error" ||
      (run.status === "complete" && Date.now() - new Date(run.updatedAt).getTime() > REINDEX_AFTER_MS)

    if (stale) {
      await upsertRun(collection, { status: "running", started_at: new Date().toISOString(), error: null })
      const total = await discoverTokens(collection, deadline)
      await upsertRun(collection, { total_supply: total })
    } else if (run.status === "complete") {
      return run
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
