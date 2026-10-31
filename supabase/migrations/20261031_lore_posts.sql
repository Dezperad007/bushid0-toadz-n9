-- NOT APPLIED. Requires approval.
create table if not exists public.lore_posts (
  id bigserial primary key,
  handle text not null,
  post_id text not null unique,
  text text not null,
  url text not null,
  posted_at timestamptz not null,
  fetched_at timestamptz not null default now(),
  tsv tsvector generated always as (to_tsvector('english', text)) stored
);
create index if not exists lore_posts_tsv_idx on public.lore_posts using gin (tsv);
create index if not exists lore_posts_posted_idx on public.lore_posts (posted_at desc);
alter table public.lore_posts enable row level security;
-- No policies: only the service role can read/write.
revoke all on public.lore_posts from anon, authenticated;
