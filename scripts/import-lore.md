# Updating the agent007 lore archive (`lore_posts`)

Lore = every original X post (plus self-reply threads) by @toadgod1017, @sat0ai, @ahushbeforedawn,
stored in Supabase `public.lore_posts` (project `isununbrkctmdgiiwgcp`, RLS on, no policies → service role only).
The agent's `searchLore` tool reads it (cached 10 min per server instance). No cron, no X API key needed.

## Account ids
| handle | user id |
|---|---|
| toadgod1017 | 1769383113518358528 |
| sat0ai | 1739304479164416000 |
| ahushbeforedawn | 2084905678330642432 |

## Update (ask Grok Bot: "update the toad lore")
1. Latest stored id per account:
   `select handle, max(post_id::numeric)::text as since_id from public.lore_posts group by handle;`
2. For each account, X MCP `get_users_posts` with `id`, `since_id`, `max_results: 25`,
   `post.fields=created_at,note_tweet,referenced_tweets,conversation_id,in_reply_to_user_id,attachments,author_id`,
   `expansions=attachments.media_keys`, `media.fields=url,preview_image_url,type`. Page with `pagination_token` until no `next_token`.
3. Filter: skip `referenced_tweets.type == retweeted`; skip replies where `in_reply_to_user_id` is not one of the 3 ids.
   Text = `note_tweet.text` if present else `text`. URL = `https://x.com/<handle>/status/<id>`.
4. Upsert (idempotent):
   ```sql
   insert into public.lore_posts (handle, post_id, text, url, posted_at, media) values (...)
   on conflict (post_id) do update set text = excluded.text, media = excluded.media, fetched_at = now();
   ```
   Use `$lore$...$lore$` dollar quoting for text.
5. No redeploy needed; new posts are searchable within ~10 minutes.

## Initial import (2026-10-30)
toadgod1017 118, sat0ai 12, ahushbeforedawn 11 (141 total; 33 reposts and 3 replies to others skipped).
Timelines paged to the end (no next_token) — complete as the API returns them.
