/** Neynar publish/campaign parsing: a queued broadcast must never be logged as "delivered=0". */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  formatNeynarSummary,
  mergeNeynarStats,
  parseNeynarCampaign,
  parseNeynarPublishResponse,
  pollNeynarCampaignStats,
  publishNeynarNotification,
} from "../lib/neynar-notifications.ts"

const root = new URL("..", import.meta.url)
const read = (p) => readFileSync(new URL(p, root), "utf8")

const CAMPAIGN = {
  id: "01a22cc1-cc09-f108-b006-af0d4a2a933a",
  status: "completed",
  stats: {
    intended_recipient_notification_token_count: 125,
    successful_sends: 26,
    error_breakdown: { jobErrors: [], httpErrors: {}, deliveryErrors: { invalidToken: 99 } },
  },
}

test("202 queued reply: queued with campaign id and no invented counts", () => {
  const r = parseNeynarPublishResponse(202, { campaign_id: "c1", status: "queued" })
  assert.equal(r.queued, true)
  assert.equal(r.campaignId, "c1")
  assert.equal(r.status, "queued")
  assert.equal(r.delivered, undefined)
  assert.equal(r.failed, undefined)
})

test("200 synchronous reply: aggregate counts are read", () => {
  const r = parseNeynarPublishResponse(200, { campaign_id: "c2", success_count: 40, failure_count: 2, not_attempted_count: 3 })
  assert.deepEqual(r, { campaignId: "c2", status: "completed", queued: false, delivered: 40, failed: 2, notAttempted: 3 })
})

test("legacy per-fid delivery list still parses", () => {
  const r = parseNeynarPublishResponse(200, { notification_deliveries: [{ status: "success" }, { status: "invalid_token" }] })
  assert.equal(r.delivered, 1)
  assert.equal(r.failed, 1)
})

test("campaign stats map to intended/delivered/invalid", () => {
  const r = parseNeynarCampaign(CAMPAIGN)
  assert.equal(r.intended, 125)
  assert.equal(r.delivered, 26)
  assert.equal(r.invalid, 99)
  assert.equal(r.failed, 99)
  assert.equal(r.queued, false)
})

test("publish -> queued, then poll fills in real counts", async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET" })
    if (init?.method === "POST") return { ok: true, status: 202, text: async () => JSON.stringify({ campaign_id: CAMPAIGN.id, status: "queued" }) }
    const running = calls.filter((c) => c.method === "GET").length === 1
    const c = running ? { ...CAMPAIGN, status: "running" } : CAMPAIGN
    return { ok: true, status: 200, text: async () => JSON.stringify({ notification_campaigns: [c] }) }
  }
  const pub = await publishNeynarNotification("k", { target_fids: [], notification: { title: "t" } }, fetchImpl)
  assert.equal(pub.ok, true)
  assert.equal(pub.queued, true)
  let t = 0
  const stats = await pollNeynarCampaignStats("k", pub.campaignId, 10_000, { fetchImpl, now: () => t, sleep: async (ms) => { t += ms }, intervalMs: 2000 })
  const merged = mergeNeynarStats(pub, stats)
  assert.equal(merged.delivered, 26)
  assert.equal(merged.intended, 125)
  assert.equal(merged.status, "completed")
  assert.equal(merged.queued, false)
  assert.match(calls[1].url, /campaign_id=01a22cc1/)
})

test("poll gives up at the deadline and returns the last stats seen", async () => {
  let t = 0
  const fetchImpl = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ notification_campaigns: [{ ...CAMPAIGN, status: "running" }] }) })
  const stats = await pollNeynarCampaignStats("k", CAMPAIGN.id, 5000, { fetchImpl, now: () => t, sleep: async (ms) => { t += ms }, intervalMs: 2000 })
  assert.equal(stats.status, "running")
  assert.ok(t <= 5000)
})

test("missing key or HTTP error never throws", async () => {
  assert.equal((await publishNeynarNotification(undefined, { target_fids: [], notification: {} })).ok, false)
  const bad = await publishNeynarNotification("k", { target_fids: [], notification: {} }, async () => ({ ok: false, status: 500, text: async () => "boom" }))
  assert.equal(bad.ok, false)
  assert.match(bad.error, /Neynar 500/)
})

test("log summary prints unknown counts as ? and includes the campaign id", () => {
  const s = formatNeynarSummary({ ok: true, campaignId: "c1", status: "queued", queued: true })
  assert.match(s, /campaign=c1/)
  assert.match(s, /delivered=\?/)
  assert.doesNotMatch(s, /delivered=0/)
})

test("routes use the shared parser and the retired Base dashboard path is gone", () => {
  const daily = read("app/api/daily-notifications/route.ts")
  const manual = read("app/api/send-notification/route.ts")
  for (const src of [daily, manual]) {
    assert.match(src, /publishNeynarNotification/)
    assert.match(src, /pollNeynarCampaignStats/)
    assert.doesNotMatch(src, /sendBaseDashboardNotifications|baseDashboard/)
  }
  assert.match(daily, /campaignId: neynarFinal\.campaignId/)
  assert.match(daily, /withLiveNeynarStats/)
  assert.match(daily, /profilesWithFid/)
  assert.doesNotMatch(daily, /farcasterUsers/)
  assert.doesNotMatch(read("lib/base-app-notifications.ts"), /dashboard\.base\.org\/api\/v1\/notifications"|fetchBaseAppOptedInUsers|sendBaseDashboardNotifications/)
})
